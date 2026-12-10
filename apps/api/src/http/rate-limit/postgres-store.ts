import { createHash } from "node:crypto";
import type { DatabaseClient } from "@repo/db";
import type { IncrementResponse, Options, Store } from "express-rate-limit";

/**
 * Fixed-window counters in PostgreSQL (`rate_limit_buckets`), shared by every
 * API instance. One atomic upsert per counted request.
 *
 * Keys are hashed (SHA-256 of "<prefix>:<client key>") so client IPs and
 * identity subjects are never stored in clear and key length is fixed.
 */
export class PostgresRateLimitStore implements Store {
  readonly localKeys = false;
  readonly prefix: string;
  private windowMs = 60_000;

  constructor(
    private readonly db: DatabaseClient,
    prefix: string,
    private readonly timeoutMs = 1_000,
  ) {
    this.prefix = prefix;
  }

  init(options: Options): void {
    this.windowMs = options.windowMs;
  }

  private hash(key: string): string {
    return createHash("sha256").update(`${this.prefix}:${key}`).digest("hex");
  }

  private withTimeout<T>(promise: Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error("Rate-limit store timed out"));
      }, this.timeoutMs);
      promise.then(
        (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        (error: unknown) => {
          clearTimeout(timer);
          reject(error instanceof Error ? error : new Error(String(error)));
        },
      );
    });
  }

  async increment(key: string): Promise<IncrementResponse> {
    const rows = await this.withTimeout(
      this.db.$queryRaw<{ hits: number; reset_at: Date }[]>`
        INSERT INTO rate_limit_buckets AS b (key, hits, reset_at)
        VALUES (${this.hash(key)}, 1, now() + ${this.windowMs}::int * interval '1 millisecond')
        ON CONFLICT (key) DO UPDATE SET
          hits = CASE WHEN b.reset_at <= now() THEN 1 ELSE b.hits + 1 END,
          reset_at = CASE WHEN b.reset_at <= now() THEN EXCLUDED.reset_at ELSE b.reset_at END
        RETURNING hits, reset_at`,
    );
    const row = rows[0];
    if (row === undefined) throw new Error("Rate-limit upsert returned no row");
    return { totalHits: row.hits, resetTime: row.reset_at };
  }

  async decrement(key: string): Promise<void> {
    await this.withTimeout(
      this.db.$executeRaw`
        UPDATE rate_limit_buckets SET hits = GREATEST(hits - 1, 0)
        WHERE key = ${this.hash(key)} AND reset_at > now()`,
    );
  }

  async resetKey(key: string): Promise<void> {
    await this.withTimeout(
      this.db
        .$executeRaw`DELETE FROM rate_limit_buckets WHERE key = ${this.hash(key)}`,
    );
  }
}

/** Deletes expired counters. Called periodically by the server. */
export async function deleteExpiredRateLimitBuckets(
  db: DatabaseClient,
): Promise<number> {
  return db.$executeRaw`DELETE FROM rate_limit_buckets WHERE reset_at < now()`;
}
