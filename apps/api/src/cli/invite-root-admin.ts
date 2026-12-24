/**
 * Entry point: `pnpm admin:invite-root` (repository root).
 * Interactive terminal command; see root-admin-invitation.ts. It needs the
 * database: the request is audited before Clerk is called.
 */
import { createDatabaseClient } from "@repo/db";
import { cliAudit, recordAudit } from "../audit/audit.js";
import { loadEnv } from "../config/env.js";
import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline/promises";
import { createPrivilegedClerkApi } from "../clerk/privileged-clerk-api.js";
import {
  EXIT_CODES,
  inviteRootAdministrator,
  resolvePrivilegedClerkConfig,
} from "./root-admin-invitation.js";

const resolved = resolvePrivilegedClerkConfig(process.env);
if (!resolved.ok) {
  console.error(`Cannot start root administrator setup.\n${resolved.problem}`);
  process.exitCode = 1;
} else {
  const readline = createInterface({ input: stdin, output: stdout });
  const db = createDatabaseClient({
    connectionString: loadEnv(process.env).DATABASE_URL,
  });
  try {
    const outcome = await inviteRootAdministrator(
      createPrivilegedClerkApi(resolved.config),
      resolved.config,
      {
        ask: (question) => readline.question(question),
        print: (line) => {
          console.log(line);
        },
      },
      // The invited address is not recorded: Clerk holds it.
      () =>
        recordAudit(db, cliAudit("admin:invite-root"), {
          action: "root_invitation.requested",
          targetType: "invitation",
          targetId: null,
        }),
    );
    process.exitCode = EXIT_CODES[outcome];
  } finally {
    readline.close();
    await db.$disconnect();
  }
}
