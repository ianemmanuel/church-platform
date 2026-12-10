/**
 * Entry point: `pnpm admin:grant-super-admin [user_…] [--additional]`
 * (repository root). Uses apps/api/.env (DATABASE_URL, CLERK_ADMIN_ISSUER).
 * Reads and writes only the database; it calls no Clerk API and prints no
 * secrets. See super-admin-grant.ts for the rules.
 */
import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline/promises";
import { createDatabaseClient } from "@repo/db";
import { loadEnv } from "../config/env.js";
import {
  GRANT_EXIT_CODES,
  grantSuperAdmin,
  REFUSAL_MESSAGES,
  type GrantMode,
} from "./super-admin-grant.js";

const args = process.argv.slice(2);
const unknown = args.filter((a) => a.startsWith("-") && a !== "--additional");
if (unknown.length > 0 || args.filter((a) => !a.startsWith("-")).length > 1) {
  console.error(
    "Usage: pnpm admin:grant-super-admin [<Clerk user ID>] [--additional]",
  );
  process.exit(1);
}
const mode: GrantMode = args.includes("--additional")
  ? "additional"
  : "bootstrap";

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
  console.log(
    mode === "bootstrap"
      ? "Grant SUPER_ADMIN to the first platform administrator."
      : "Grant an ADDITIONAL SUPER_ADMIN (explicit operation).",
  );
  console.log(`Privileged Clerk application: ${issuer}`);
  const subject =
    args.find((a) => !a.startsWith("-")) ??
    (await readline.question(
      "Clerk user ID (privileged application → Users → user → User ID, user_…): ",
    ));

  const outcome = await grantSuperAdmin(db, {
    issuer,
    subject,
    mode,
    confirm: async (target) => {
      console.log("\nAccount to receive SUPER_ADMIN (every permission):");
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

  if (outcome.kind === "granted") {
    console.log(
      `\nSUPER_ADMIN granted (${outcome.mode}). It applies on the account's next request to the API.`,
    );
  } else if (outcome.kind === "already-granted") {
    console.log("\nThis account is already a SUPER_ADMIN. Nothing changed.");
  } else {
    console.error(`\nRefused: ${REFUSAL_MESSAGES[outcome.reason]}`);
  }
  process.exitCode = GRANT_EXIT_CODES[outcome.kind];
} catch (error) {
  console.error(
    `\nFailed: ${error instanceof Error ? error.name : "unexpected error"}. Nothing was granted.`,
  );
  process.exitCode = 1;
} finally {
  readline.close();
  await db.$disconnect();
}
