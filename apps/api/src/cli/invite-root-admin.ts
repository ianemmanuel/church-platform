/**
 * Entry point: `pnpm admin:invite-root` (repository root).
 * Interactive terminal command; see root-admin-invitation.ts.
 */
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
    );
    process.exitCode = EXIT_CODES[outcome];
  } finally {
    readline.close();
  }
}
