/**
 * `pnpm engagement:cleanup` (repository root).
 *
 * Deletes anonymous deduplication rows older than yesterday (UTC). Safe to run
 * any number of times; schedule it daily. Nothing schedules it by itself.
 */
import { createDatabaseClient } from "@repo/db";
import { loadEnv } from "../config/env.js";
import { cleanupEngagement } from "../engagement/engagement.js";

let env: ReturnType<typeof loadEnv>;
try {
  env = loadEnv(process.env);
} catch (error) {
  console.error(
    error instanceof Error ? error.message : "Invalid configuration",
  );
  process.exit(1);
}

const db = createDatabaseClient({ connectionString: env.DATABASE_URL });
try {
  const removed = await cleanupEngagement(db);
  console.log(`Removed ${removed} expired deduplication rows.`);
} finally {
  await db.$disconnect();
}
