/**
 * TEST-ONLY: a throwaway PostgreSQL schema with every real migration applied,
 * so tests that touch global invariants (the one Pastor office) never see or
 * change development data.
 *
 * Isolation:
 *   - Tests never use the development database. They use a dedicated
 *     database named `<development database>_test` on the same server,
 *     created on demand; one throwaway schema per suite inside it.
 *   - The migration SQL files (the same files `prisma migrate deploy` runs)
 *     are applied in order, in-process, inside that schema. No `npx`/Prisma
 *     CLI process is spawned per suite, so there is no process start-up race,
 *     and Prisma's database-wide migration advisory lock (shared by every
 *     concurrent suite, 10 s timeout) is not involved.
 *   - Database creation is serialised with a session advisory lock on the
 *     server, and a failure at any step throws with the underlying error.
 *
 * `prisma migrate status/deploy` against a database is verified separately
 * (see PROGRESS.md), not by every suite.
 */
import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createDatabaseClient, type DatabaseClient } from "@repo/db";

const migrationsDir = fileURLToPath(
  new URL("../../../../packages/db/prisma/migrations/", import.meta.url),
);

/** Arbitrary constant shared by all suites for creating the test database. */
const CREATE_DATABASE_LOCK = 7_202_612_100;

export interface IsolatedDatabase {
  db: DatabaseClient;
  schema: string;
  /** Connection string of the dedicated test database (never the dev one). */
  testDatabaseUrl: string;
  /** Applies the migrations held back by `before`. */
  applyRemainingMigrations(): Promise<void>;
  drop(): Promise<void>;
}

/** `…/church_platform?schema=public` → `…/church_platform_test`. */
export function testDatabaseUrlFor(developmentUrl: string): string {
  const url = new URL(developmentUrl);
  const name = decodeURIComponent(url.pathname.replace(/^\//, ""));
  if (name === "") throw new Error("DATABASE_URL has no database name.");
  url.pathname = `/${name.endsWith("_test") ? name : `${name}_test`}`;
  url.searchParams.delete("schema");
  return url.toString();
}

function migrationFiles(): { name: string; sql: string }[] {
  return readdirSync(migrationsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
    .map((name) => ({
      name,
      sql: readFileSync(`${migrationsDir}${name}/migration.sql`, "utf8"),
    }));
}

async function ensureDatabase(testUrl: string): Promise<void> {
  const target = new URL(testUrl);
  const name = decodeURIComponent(target.pathname.slice(1));
  if (!name.endsWith("_test")) {
    throw new Error("Refusing to create a non-test database.");
  }
  const maintenance = new URL(testUrl);
  maintenance.pathname = "/postgres";
  const admin = createDatabaseClient({
    connectionString: maintenance.toString(),
    maxConnections: 1,
  });
  try {
    // Session-level lock: one connection (max 1), so lock and unlock match.
    await admin.$executeRaw`SELECT pg_advisory_lock(${CREATE_DATABASE_LOCK}::bigint)`;
    try {
      const existing = await admin.$queryRaw<
        unknown[]
      >`SELECT 1 FROM pg_database WHERE datname = ${name}`;
      if (existing.length === 0) {
        await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
      }
    } finally {
      await admin.$executeRaw`SELECT pg_advisory_unlock(${CREATE_DATABASE_LOCK}::bigint)`;
    }
  } finally {
    await admin.$disconnect();
  }
}

export async function createIsolatedDatabase(
  developmentUrl: string,
  /** `before`: stop before this migration (to test a data backfill). */
  options: { before?: string } = {},
): Promise<IsolatedDatabase> {
  const testDatabaseUrl = testDatabaseUrlFor(developmentUrl);
  const schema = `test_${randomBytes(6).toString("hex")}`;
  await ensureDatabase(testDatabaseUrl);

  const db = createDatabaseClient({
    connectionString: testDatabaseUrl,
    schema,
  });
  const drop = async () => {
    await db.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await db.$disconnect();
  };
  const all = migrationFiles();
  const cut =
    options.before === undefined
      ? all.length
      : all.findIndex((m) => m.name === options.before);
  if (cut === -1) throw new Error(`Unknown migration ${options.before}.`);

  const apply = async (migrations: typeof all) => {
    for (const migration of migrations) {
      try {
        // No bind parameters: pg uses the simple query protocol, which allows
        // a whole migration file (many statements) in one call. The explicit
        // transaction + SET LOCAL pins unqualified names to this schema and
        // makes a failing migration leave nothing behind.
        await db.$executeRawUnsafe(
          `BEGIN;\nSET LOCAL search_path TO "${schema}";\n${migration.sql}\nCOMMIT;`,
        );
      } catch (error) {
        throw new Error(
          `Migration ${migration.name} failed in test schema ${schema}: ${
            error instanceof Error ? error.message : String(error)
          }`,
          { cause: error },
        );
      }
    }
  };
  try {
    await db.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    await apply(all.slice(0, cut));
  } catch (error) {
    await drop().catch(() => undefined);
    throw error;
  }
  return {
    db,
    schema,
    testDatabaseUrl,
    applyRemainingMigrations: () => apply(all.slice(cut)),
    drop,
  };
}
