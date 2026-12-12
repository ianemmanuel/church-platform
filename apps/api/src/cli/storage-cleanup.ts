/**
 * `pnpm storage:cleanup [--dry-run] [--limit N]` (repository root).
 *
 * Schedules and removes orphaned cover-image objects (see media/cleanup.ts).
 * Safe to run any number of times, for example every hour from a scheduler.
 * `--dry-run` prints what would happen and changes nothing (no database
 * writes, no storage calls). Prints counts only: no paths, URLs or keys.
 */
import { createDatabaseClient } from "@repo/db";
import { loadEnv } from "../config/env.js";
import { createLogger } from "../infrastructure/logger.js";
import { runMediaCleanup } from "../media/cleanup.js";
import { createSupabaseObjectStorage } from "../storage/supabase-storage.js";

let env: ReturnType<typeof loadEnv>;
try {
  env = loadEnv(process.env);
} catch (error) {
  console.error(
    error instanceof Error ? error.message : "Invalid configuration",
  );
  process.exit(1);
}

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const limitIndex = args.indexOf("--limit");
const limit = limitIndex === -1 ? 200 : Number(args[limitIndex + 1]);
const known = new Set(["--dry-run", "--limit", String(limit)]);
if (
  !Number.isInteger(limit) ||
  limit < 1 ||
  limit > 5000 ||
  args.some((a) => !known.has(a))
) {
  console.error("Usage: pnpm storage:cleanup [--dry-run] [--limit 1..5000]");
  process.exit(1);
}

const storage =
  env.SUPABASE_URL === undefined || env.SUPABASE_SERVICE_ROLE_KEY === undefined
    ? undefined
    : createSupabaseObjectStorage({
        url: env.SUPABASE_URL,
        serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY,
        bucket: env.SUPABASE_STORAGE_BUCKET,
      });
if (storage === undefined && !dryRun) {
  console.warn(
    "Supabase Storage is not configured: objects can be scheduled but not removed.",
  );
}

const db = createDatabaseClient({ connectionString: env.DATABASE_URL });
try {
  const report = await runMediaCleanup(
    {
      db,
      storage,
      logger: createLogger({ NODE_ENV: env.NODE_ENV, LOG_LEVEL: "warn" }),
    },
    { dryRun, limit },
  );
  console.log(
    dryRun ? "Cleanup dry run (nothing changed):" : "Cleanup finished:",
  );
  for (const [name, value] of Object.entries(report)) {
    if (name !== "dryRun") console.log(`  ${name}: ${String(value)}`);
  }
  if (report.failed > 0) process.exitCode = 2;
} finally {
  await db.$disconnect();
}
