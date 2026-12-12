import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/prisma/client.js";

export interface DatabaseClientOptions {
  /** PostgreSQL connection string. Validated by the caller (apps/api). */
  connectionString: string;
  /** Upper bound for pooled connections held by this process. */
  maxConnections?: number;
  /**
   * PostgreSQL schema to use instead of the default `public`. Intended for
   * isolated test databases only.
   */
  schema?: string;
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
  const adapter = new PrismaPg(
    {
      connectionString: options.connectionString,
      // The adapter's `schema` option only qualifies Prisma's OWN queries.
      // Raw SQL and trigger bodies resolve names through search_path, so an
      // isolated (test) schema must be set there too.
      ...(options.schema === undefined
        ? {}
        : { options: `-c search_path=${options.schema}` }),
      ...(options.maxConnections === undefined
        ? {}
        : { max: options.maxConnections }),
    },
    options.schema === undefined ? undefined : { schema: options.schema },
  );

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
