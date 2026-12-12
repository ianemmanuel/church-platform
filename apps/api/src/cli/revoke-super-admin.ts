/**
 * Entry point: `pnpm admin:revoke-super-admin [user_…]` (repository root).
 * Uses apps/api/.env (DATABASE_URL, CLERK_ADMIN_ISSUER). Reads and writes only
 * the database; it calls no Clerk API and prints no secrets. See
 * super-admin-revoke.ts for the rules (the last operational SUPER_ADMIN can
 * never be revoked).
 */
import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline/promises";
import { createDatabaseClient } from "@repo/db";
import { loadEnv } from "../config/env.js";
import {
  REVOKE_EXIT_CODES,
  REVOKE_REFUSAL_MESSAGES,
  revokeSuperAdmin,
} from "./super-admin-revoke.js";

const args = process.argv.slice(2);
if (
  args.some((a) => a.startsWith("-")) ||
  args.filter((a) => !a.startsWith("-")).length > 1
) {
  console.error("Usage: pnpm admin:revoke-super-admin [<Clerk user ID>]");
  process.exit(1);
}

let env: ReturnType<typeof loadEnv>;
try {
  env = loadEnv(process.env);
} catch (error) {
  console.error(
    error instanceof Error ? error.message : "Invalid configuration",
  );
  process.exit(1);
}
const issuer = env.CLERK_ADMIN_ISSUER;
if (issuer === undefined) {
  console.error("CLERK_ADMIN_ISSUER must be set in apps/api/.env.");
  process.exit(1);
}

const readline = createInterface({ input: stdin, output: stdout });
const db = createDatabaseClient({ connectionString: env.DATABASE_URL });
try {
  console.log("Revoke SUPER_ADMIN from an administrator.");
  console.log(`Privileged Clerk application: ${issuer}`);
  const subject =
    args[0] ??
    (await readline.question(
      "Clerk user ID (privileged application → Users → user → User ID, user_…): ",
    ));

  const outcome = await revokeSuperAdmin(db, {
    issuer,
    subject,
    confirm: async (target) => {
      console.log("\nAccount that will LOSE SUPER_ADMIN:");
      console.log(`  Clerk user ID:    ${target.subject}`);
      console.log(`  Name:             ${target.name ?? "(not set)"}`);
      console.log(`  Primary email:    ${target.email ?? "(not set)"}`);
      console.log(`  Internal user ID: ${target.userId}`);
      const answer = await readline.question(
        "\nType the Clerk user ID again to confirm (anything else cancels): ",
      );
      return answer.trim() === target.subject;
    },
  });

  if (outcome.kind === "revoked") {
    console.log(
      "\nSUPER_ADMIN revoked. It ends on the account's next request to the API.",
    );
  } else if (outcome.kind === "not-granted") {
    console.log("\nThis account is not a SUPER_ADMIN. Nothing changed.");
  } else {
    console.error(`\nRefused: ${REVOKE_REFUSAL_MESSAGES[outcome.reason]}`);
  }
  process.exitCode = REVOKE_EXIT_CODES[outcome.kind];
} catch (error) {
  console.error(
    `\nFailed: ${error instanceof Error ? error.name : "unexpected error"}. Nothing was revoked.`,
  );
  process.exitCode = 1;
} finally {
  readline.close();
  await db.$disconnect();
}
