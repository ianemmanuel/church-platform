import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/prisma/client.js";

export interface DatabaseClientOptions {
  /** PostgreSQL connection string. Validated by the caller (apps/api). */
  connectionString: string;
  /** Upper bound for pooled connections held by this process. */
  maxConnections?: number;
}

export type DatabaseClient = PrismaClient;

/**
 * Creates a Prisma client backed by the `pg` driver adapter.
 *
 * The caller owns the client's lifecycle: create exactly one per process and
 * call `$disconnect()` during shutdown. This package never reads environment
 * variables itself, so configuration and validation stay in the application.
 */
export function createDatabaseClient(
  options: DatabaseClientOptions,
): DatabaseClient {
  const adapter = new PrismaPg({
    connectionString: options.connectionString,
    ...(options.maxConnections === undefined
      ? {}
      : { max: options.maxConnections }),
  });

  return new PrismaClient({ adapter });
}

/**
 * Runs a trivial query to confirm the database is reachable.
 * Resolves with the round-trip latency in milliseconds; rejects on failure.
 */
export async function pingDatabase(client: DatabaseClient): Promise<number> {
  const startedAt = performance.now();
  await client.$queryRaw`SELECT 1`;
  return Math.round(performance.now() - startedAt);
}
