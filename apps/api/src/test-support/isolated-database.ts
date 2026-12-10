/**
 * TEST-ONLY: a throwaway PostgreSQL schema with every real migration applied
 * (`prisma migrate deploy`), so tests that touch global invariants (the one
 * Pastor office) never see or change development data. Dropped afterwards.
 */
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createDatabaseClient, type DatabaseClient } from "@repo/db";

const dbPackageDir = fileURLToPath(
  new URL("../../../../packages/db/", import.meta.url),
);

export interface IsolatedDatabase {
  db: DatabaseClient;
  schema: string;
  drop(): Promise<void>;
}

export function createIsolatedDatabase(databaseUrl: string): IsolatedDatabase {
  const schema = `test_${randomBytes(6).toString("hex")}`;
  const url = new URL(databaseUrl);
  url.searchParams.set("schema", schema);
  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    cwd: dbPackageDir,
    env: { ...process.env, DATABASE_URL: url.toString() },
    stdio: "pipe",
    shell: process.platform === "win32",
  });
  const db = createDatabaseClient({ connectionString: databaseUrl, schema });
  return {
    db,
    schema,
    async drop() {
      await db.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await db.$disconnect();
    },
  };
}
