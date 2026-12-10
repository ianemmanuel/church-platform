/**
 * One-time bootstrap: invite the first (root) administrator into the
 * PRIVILEGED Clerk application. Run from a terminal only; there is no HTTP
 * endpoint for this.
 *
 * The invitation only lets that person create an account in the privileged
 * Clerk application. It grants NO internal authority: there is no role
 * system yet (Phase 3), nothing is written to Clerk metadata, and nothing is
 * linked by email. Platform ownership will be granted in Phase 3 by an
 * explicit, server-side step bound to the account's (issuer, subject).
 */
import { createClerkClient } from "@clerk/backend";
import { isClerkAPIResponseError } from "@clerk/backend/errors";
import { z } from "zod";
import { loadEnv } from "../config/env.js";

/** Days the invitation link stays valid (Clerk's default is 30). */
export const INVITATION_EXPIRES_IN_DAYS = 7;

/** The few Clerk Backend API operations this command needs. */
export interface PrivilegedClerkApi {
  countUsers(): Promise<number>;
  countUsersWithEmail(email: string): Promise<number>;
  listPendingInvitations(): Promise<{ id: string; emailAddress: string }[]>;
  createInvitation(email: string): Promise<{ id: string }>;
}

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
  | "network-error";

export interface PrivilegedClerkConfig {
  secretKey: string;
  /** "test" or "live", from the key prefix (not secret). */
  mode: "test" | "live";
}

/**
 * Reads the privileged application's secret key from the API's validated
 * configuration. Never reads the public application's key.
 */
export function resolvePrivilegedClerkConfig(
  source: NodeJS.ProcessEnv,
):
  { ok: true; config: PrivilegedClerkConfig } | { ok: false; problem: string } {
  let secretKey: string | undefined;
  try {
    secretKey = loadEnv(source).CLERK_ADMIN_SECRET_KEY;
  } catch (error) {
    // loadEnv messages name variables, never values.
    return {
      ok: false,
      problem: error instanceof Error ? error.message : "Invalid configuration",
    };
  }
  if (secretKey === undefined) {
    return {
      ok: false,
      problem:
        "CLERK_ADMIN_SECRET_KEY is not set in apps/api/.env (privileged Clerk application → API keys).",
    };
  }
  return {
    ok: true,
    config: {
      secretKey,
      mode: secretKey.startsWith("sk_live_") ? "live" : "test",
    },
  };
}

/** Binds the Clerk SDK to the privileged application's secret key only. */
export function createPrivilegedClerkApi(
  config: PrivilegedClerkConfig,
  createClient: typeof createClerkClient = createClerkClient,
): PrivilegedClerkApi {
  const clerk = createClient({ secretKey: config.secretKey });
  return {
    countUsers: () => clerk.users.getCount(),
    countUsersWithEmail: (email) =>
      clerk.users.getCount({ emailAddress: [email] }),
    async listPendingInvitations() {
      const { data } = await clerk.invitations.getInvitationList({
        status: "pending",
        limit: 100,
      });
      return data.map(({ id, emailAddress }) => ({ id, emailAddress }));
    },
    async createInvitation(email) {
      const invitation = await clerk.invitations.createInvitation({
        emailAddress: email,
        notify: true,
        ignoreExisting: false,
        expiresInDays: INVITATION_EXPIRES_IN_DAYS,
        // Deliberately no publicMetadata: Clerk metadata never carries authority.
      });
      return { id: invitation.id };
    },
  };
}

const emailSchema = z.email().max(320);

export function normalizeEmail(input: string): string | undefined {
  const candidate = input.trim().toLowerCase();
  return emailSchema.safeParse(candidate).success ? candidate : undefined;
}

function describeFailure(error: unknown): {
  outcome: InvitationOutcome;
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
  config: PrivilegedClerkConfig,
  terminal: Terminal,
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
    const pending = await api.listPendingInvitations();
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
        "Further administrators are invited by an authorized administrator (Phase 3).",
      );
      return "not-first-administrator";
    }
  } catch (error) {
    const failure = describeFailure(error);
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
    const invitation = await api.createInvitation(email);
    print("");
    print(`Invitation sent to ${email} (invitation ${invitation.id}).`);
    print(`It expires in ${INVITATION_EXPIRES_IN_DAYS} days. Next steps:`);
    print("  1. Open the invitation email and finish creating the account.");
    print(
      "  2. Sign in to the admin app (http://localhost:3001/sign-in locally).",
    );
    print(
      "  3. With the admin webhook configured, an ADMIN row appears in external_identities.",
    );
    print("Platform-owner authority is granted separately in Phase 3.");
    return "invited";
  } catch (error) {
    const failure = describeFailure(error);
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
};
