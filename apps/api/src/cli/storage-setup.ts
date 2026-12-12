/**
 * `pnpm storage:setup` (repository root).
 *
 * Creates the PRIVATE message-media bucket in your Supabase project, or aligns
 * an existing one with the policy (private, 5 MiB, JPEG/PNG/WebP). It never
 * deletes or empties a bucket and never touches objects. Run it once per
 * Supabase project, against the project named in apps/api/.env.
 */
import { loadEnv } from "../config/env.js";
import { COVER_IMAGE_LIMITS, IMAGE_TYPES } from "../media/policy.js";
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
if (
  env.SUPABASE_URL === undefined ||
  env.SUPABASE_SERVICE_ROLE_KEY === undefined
) {
  console.error(
    "SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in apps/api/.env.",
  );
  process.exit(1);
}

const storage = createSupabaseObjectStorage({
  url: env.SUPABASE_URL,
  serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY,
  bucket: env.SUPABASE_STORAGE_BUCKET,
});
try {
  const result = await storage.ensureBucket(env.SUPABASE_STORAGE_BUCKET, {
    public: false,
    fileSizeLimit: COVER_IMAGE_LIMITS.maxBytes,
    allowedMimeTypes: Object.keys(IMAGE_TYPES),
  });
  console.log(
    `Bucket "${env.SUPABASE_STORAGE_BUCKET}" ${result} (private, ${COVER_IMAGE_LIMITS.maxBytes / (1024 * 1024)} MB, ${Object.keys(IMAGE_TYPES).join(", ")}).`,
  );
} catch {
  console.error(
    "Could not configure the bucket. Check SUPABASE_URL and the service-role key.",
  );
  process.exit(1);
}
