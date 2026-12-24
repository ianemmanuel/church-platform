/**
 * `pnpm admin:reconcile-invitations` (repository root).
 *
 * Settles invitations whose state is uncertain because Clerk and PostgreSQL
 * cannot change atomically: adopts or fails SENDING rows, marks revoked and
 * expired ones, confirms accepted ones, and retries Clerk revocations.
 * Safe to run any number of times. Prints counts only (no emails, no links).
 */
import { cliAudit } from "../audit/audit.js";
import { createDatabaseClient } from "@repo/db";
import {
  createPrivilegedClerkApi,
  privilegedClerkConfig,
} from "../clerk/privileged-clerk-api.js";
import { loadEnv } from "../config/env.js";
import { createLogger } from "../infrastructure/logger.js";
import { createInvitationService } from "../invitations/invitations.js";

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
  env.CLERK_ADMIN_SECRET_KEY === undefined ||
  env.CLERK_ADMIN_ISSUER === undefined
) {
  console.error(
    "CLERK_ADMIN_SECRET_KEY and CLERK_ADMIN_ISSUER must be set in apps/api/.env.",
  );
  process.exit(1);
}

const db = createDatabaseClient({ connectionString: env.DATABASE_URL });
try {
  const summary = await createInvitationService({
    db,
    clerk: createPrivilegedClerkApi(
      privilegedClerkConfig(env.CLERK_ADMIN_SECRET_KEY),
    ),
    adminAppOrigin: env.ADMIN_APP_ORIGIN,
    adminIssuer: env.CLERK_ADMIN_ISSUER,
    logger: createLogger({ NODE_ENV: env.NODE_ENV, LOG_LEVEL: "warn" }),
  }).reconcile(cliAudit("admin:reconcile-invitations"));
  console.log("Invitation reconciliation finished:");
  for (const [name, count] of Object.entries(summary))
    console.log(`  ${name}: ${count}`);
} finally {
  await db.$disconnect();
}
