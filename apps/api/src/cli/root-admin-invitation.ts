/**
 * One-time bootstrap: invite the first (root) administrator into the
 * PRIVILEGED Clerk application. Run from a terminal only; there is no HTTP
 * endpoint for this.
 *
 * The invitation only lets that person create an account in the privileged
 * Clerk application. It grants NO internal authority: nothing is written to
 * Clerk metadata and nothing is linked by email. SUPER_ADMIN is granted
 * afterwards by `pnpm admin:grant-super-admin`, an explicit terminal step
 * bound to the account's (issuer, subject).
 */
import { isClerkAPIResponseError } from "@clerk/backend/errors";
import {
  invitationRedirectUrl,
  normalizeEmail,
  privilegedClerkConfig,
  type PrivilegedClerkApi,
  type PrivilegedClerkConfig,
} from "../clerk/privileged-clerk-api.js";
import { loadEnv } from "../config/env.js";

/** Days the invitation link stays valid (Clerk's default is 30). */
export const INVITATION_EXPIRES_IN_DAYS = 7;

export interface Terminal {
  ask(question: string): Promise<string>;
  print(line: string): void;
}

export type InvitationOutcome =
  | "invited"
  | "already-invited"
  | "already-registered"
  | "invalid-email"
  | "cancelled"
  | "not-first-administrator"
  | "clerk-error"
  | "network-error"
  | "audit-error";

export interface RootInvitationConfig extends PrivilegedClerkConfig {
  /** Origin of apps/admin; invitees return to <origin>/accept-invitation. */
  adminAppOrigin: string;
}

/**
 * Reads the privileged application's secret key (and the admin app origin)
 * from the API's validated configuration. Never reads the public key.
 */
export function resolvePrivilegedClerkConfig(
  source: NodeJS.ProcessEnv,
): { ok: true; config: RootInvitationConfig } | { ok: false; problem: string } {
  let env: ReturnType<typeof loadEnv>;
  try {
    env = loadEnv(source);
  } catch (error) {
    // loadEnv messages name variables, never values.
    return {
      ok: false,
      problem: error instanceof Error ? error.message : "Invalid configuration",
    };
  }
  if (env.CLERK_ADMIN_SECRET_KEY === undefined) {
    return {
      ok: false,
      problem:
        "CLERK_ADMIN_SECRET_KEY is not set in apps/api/.env (privileged Clerk application → API keys).",
    };
  }
  return {
    ok: true,
    config: {
      ...privilegedClerkConfig(env.CLERK_ADMIN_SECRET_KEY),
      adminAppOrigin: env.ADMIN_APP_ORIGIN,
    },
  };
}

export function describeClerkFailure(error: unknown): {
  outcome: "clerk-error" | "network-error";
  message: string;
} {
  if (isClerkAPIResponseError(error)) {
    // Status and error codes only: never the raw response.
    const codes = error.errors.map((e) => e.code).join(", ") || "none";
    const hint =
      error.status === 401 || error.status === 403
        ? " Check that CLERK_ADMIN_SECRET_KEY is the privileged application's current secret key."
        : "";
    return {
      outcome: "clerk-error",
      message: `Clerk rejected the request (HTTP ${error.status}, codes: ${codes}).${hint}`,
    };
  }
  return {
    outcome: "network-error",
    message: `Could not reach Clerk (${error instanceof Error ? error.name : "unknown error"}). Check your connection and try again; nothing was sent.`,
  };
}

/**
 * Interactive flow. Every check happens BEFORE the confirmation, and the
 * invitation is created only after an explicit "yes".
 */
export async function inviteRootAdministrator(
  api: PrivilegedClerkApi,
  config: RootInvitationConfig,
  terminal: Terminal,
  /** Writes the audit record. It runs first: no record, no invitation. */
  recordRequest: () => Promise<void>,
): Promise<InvitationOutcome> {
  const print = (line: string) => {
    terminal.print(line);
  };
  print("");
  print("Initial root administrator setup");
  print("================================");
  print(
    "Sends a Clerk invitation from the PRIVILEGED (admin) Clerk application.",
  );
  print(
    `Clerk mode: ${config.mode}. This grants no platform authority by itself.`,
  );
  print("");

  const email = normalizeEmail(
    await terminal.ask("Root administrator email: "),
  );
  if (email === undefined) {
    print("That is not a valid email address. Nothing was sent.");
    return "invalid-email";
  }

  try {
    if ((await api.countUsersWithEmail(email)) > 0) {
      print(
        `${email} already has an account in the privileged application. Nothing was sent.`,
      );
      print("They can sign in to the admin app now.");
      return "already-registered";
    }
    const pending = await api.listInvitations({ status: "pending" });
    if (
      pending.some(
        (invitation) => invitation.emailAddress.toLowerCase() === email,
      )
    ) {
      print(`${email} already has a pending invitation. Nothing was sent.`);
      print(
        "Ask them to use the existing email, or revoke it in the Clerk dashboard first.",
      );
      return "already-invited";
    }
    const users = await api.countUsers();
    if (users > 0 || pending.length > 0) {
      print("Refused: this command only bootstraps the FIRST administrator.");
      print(
        `The privileged application already has ${users} user(s) and ${pending.length} pending invitation(s).`,
      );
      print(
        "Further administrators and staff are invited by an authorized administrator.",
      );
      return "not-first-administrator";
    }
  } catch (error) {
    const failure = describeClerkFailure(error);
    print(failure.message);
    return failure.outcome;
  }

  print("");
  print(`About to invite ${email} as the first privileged administrator.`);
  const answer = await terminal.ask('Type "yes" to send the invitation: ');
  if (answer.trim().toLowerCase() !== "yes") {
    print("Cancelled. Nothing was sent.");
    return "cancelled";
  }

  try {
    await recordRequest();
  } catch {
    print(
      "Could not write the audit record (is the database running and migrated?). Nothing was sent.",
    );
    return "audit-error";
  }

  const redirectUrl = invitationRedirectUrl(config.adminAppOrigin);
  try {
    const invitation = await api.createInvitation({
      email,
      redirectUrl,
      expiresInDays: INVITATION_EXPIRES_IN_DAYS,
      // No invitationRef: the root administrator is not a Pastor/Contributor
      // invitation, and Clerk metadata never carries authority.
    });
    print("");
    print(`Invitation sent to ${email} (invitation ${invitation.id}).`);
    print(`It expires in ${INVITATION_EXPIRES_IN_DAYS} days. Next steps:`);
    print(`  1. Open the invitation email; it leads to ${redirectUrl}.`);
    print("  2. Finish creating the account there; you land in the admin app.");
    print(
      "  3. With the admin webhook configured, an ADMIN user and identity are recorded.",
    );
    print(
      "SUPER_ADMIN authority is granted separately (`pnpm admin:grant-super-admin`).",
    );
    return "invited";
  } catch (error) {
    const failure = describeClerkFailure(error);
    print(failure.message);
    return failure.outcome;
  }
}

export const EXIT_CODES: Record<InvitationOutcome, number> = {
  invited: 0,
  "already-invited": 0,
  "already-registered": 0,
  cancelled: 1,
  "invalid-email": 1,
  "not-first-administrator": 1,
  "clerk-error": 1,
  "network-error": 1,
  "audit-error": 1,
};
