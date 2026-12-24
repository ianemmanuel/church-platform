/**
 * Grants the SUPER_ADMIN role. Terminal only (`pnpm admin:grant-super-admin`):
 * there is no HTTP route, UI action, invitation or Clerk-metadata path that
 * can create a SUPER_ADMIN.
 *
 * The target is identified by the PRIVILEGED Clerk application's issuer
 * (from apps/api/.env, never from input) and the Clerk user ID, never by
 * email. It must be a synchronised privileged identity that is not banned or
 * deleted, owned by an ACTIVE internal user.
 *
 * Modes:
 *   - bootstrap (default): only when NO SUPER_ADMIN exists yet. PostgreSQL
 *     allows one bootstrap grant ever (UNIQUE bootstrap_slot).
 *   - additional (`--additional`): a separate, explicit operation for a
 *     further SUPER_ADMIN once one exists; same checks and confirmation.
 * Every check is repeated inside the transaction, under the identity and
 * super-admin advisory locks, so concurrent runs cannot both succeed.
 */
import { cliAudit, recordAudit } from "../audit/audit.js";
import {
  ExternalIdentityStatus,
  IdentityDomain,
  Prisma,
  UserStatus,
  type DatabaseClient,
} from "@repo/db";
import { lock, LockKeys } from "../infrastructure/advisory-locks.js";

export type GrantMode = "bootstrap" | "additional";

export type GrantRefusal =
  | "INVALID_USER_ID"
  | "IDENTITY_NOT_FOUND"
  | "NOT_PRIVILEGED"
  | "IDENTITY_BANNED"
  | "IDENTITY_DELETED"
  | "USER_NOT_ACTIVE"
  | "SUPER_ADMIN_EXISTS"
  | "NO_SUPER_ADMIN_YET"
  | "NOT_CONFIRMED";

export type GrantOutcome =
  | { kind: "granted"; userId: string; mode: GrantMode }
  | { kind: "already-granted"; userId: string }
  | { kind: "refused"; reason: GrantRefusal };

export interface GrantTarget {
  subject: string;
  userId: string;
  name: string | null;
  email: string | null;
  mode: GrantMode;
}

/** Clerk user IDs look like `user_2abc...`. */
export const CLERK_USER_ID_PATTERN = /^user_[A-Za-z0-9]{8,64}$/;

export const REFUSAL_MESSAGES: Record<GrantRefusal, string> = {
  INVALID_USER_ID:
    "That is not a Clerk user ID. It starts with user_ (Clerk dashboard → privileged application → Users → the user → User ID).",
  IDENTITY_NOT_FOUND:
    "No synchronised account with that user ID exists in the PRIVILEGED Clerk application. Check that the ID comes from the privileged application (not the public one), that the person has signed up, and that the admin webhook has delivered user.created.",
  NOT_PRIVILEGED: "That identity is not a privileged (admin) identity.",
  IDENTITY_BANNED: "That account is banned in Clerk.",
  IDENTITY_DELETED: "That account was deleted in Clerk.",
  USER_NOT_ACTIVE: "That account is suspended or deactivated.",
  SUPER_ADMIN_EXISTS:
    "A SUPER_ADMIN already exists. Bootstrap runs only once; to add another SUPER_ADMIN deliberately, rerun with --additional.",
  NO_SUPER_ADMIN_YET:
    "No SUPER_ADMIN exists yet. Run the bootstrap (without --additional) first.",
  NOT_CONFIRMED: "Not confirmed. Nothing was changed.",
};

type Db = DatabaseClient | Prisma.TransactionClient;

type Checked =
  | { ok: true; target: GrantTarget; alreadyGranted: boolean }
  | { ok: false; reason: GrantRefusal };

async function check(
  db: Db,
  issuer: string,
  subject: string,
  mode: GrantMode,
): Promise<Checked> {
  const identity = await db.externalIdentity.findUnique({
    where: { issuer_subject: { issuer, subject } },
    include: { user: { include: { superAdminGrant: true } } },
  });
  if (identity === null) return { ok: false, reason: "IDENTITY_NOT_FOUND" };
  if (
    identity.domain !== IdentityDomain.ADMIN ||
    identity.user.domain !== IdentityDomain.ADMIN
  ) {
    return { ok: false, reason: "NOT_PRIVILEGED" };
  }
  if (
    identity.status === ExternalIdentityStatus.DELETED ||
    identity.deletedAt !== null
  ) {
    return { ok: false, reason: "IDENTITY_DELETED" };
  }
  if (identity.status === ExternalIdentityStatus.BANNED || identity.banned) {
    return { ok: false, reason: "IDENTITY_BANNED" };
  }
  if (identity.user.status !== UserStatus.ACTIVE) {
    return { ok: false, reason: "USER_NOT_ACTIVE" };
  }
  const target: GrantTarget = {
    subject,
    userId: identity.userId,
    name:
      [identity.user.firstName, identity.user.lastName]
        .filter(Boolean)
        .join(" ") || null,
    email: identity.primaryEmail,
    mode,
  };
  if (identity.user.superAdminGrant !== null) {
    return { ok: true, target, alreadyGranted: true };
  }
  const existing = await db.superAdminGrant.count();
  if (mode === "bootstrap" && existing > 0) {
    return { ok: false, reason: "SUPER_ADMIN_EXISTS" };
  }
  if (mode === "additional" && existing === 0) {
    return { ok: false, reason: "NO_SUPER_ADMIN_YET" };
  }
  return { ok: true, target, alreadyGranted: false };
}

export async function grantSuperAdmin(
  db: DatabaseClient,
  params: {
    /** Issuer of the PRIVILEGED Clerk application, from server config. */
    issuer: string;
    subject: string;
    mode: GrantMode;
    /** Shows the target and asks for explicit confirmation. */
    confirm: (target: GrantTarget) => Promise<boolean>;
  },
): Promise<GrantOutcome> {
  const subject = params.subject.trim();
  if (!CLERK_USER_ID_PATTERN.test(subject)) {
    return { kind: "refused", reason: "INVALID_USER_ID" };
  }
  const preview = await check(db, params.issuer, subject, params.mode);
  if (!preview.ok) return { kind: "refused", reason: preview.reason };
  if (preview.alreadyGranted) {
    return { kind: "already-granted", userId: preview.target.userId };
  }
  if (!(await params.confirm(preview.target))) {
    return { kind: "refused", reason: "NOT_CONFIRMED" };
  }

  try {
    return await db.$transaction(async (tx): Promise<GrantOutcome> => {
      await lock(tx, LockKeys.identity(params.issuer, subject));
      await lock(tx, LockKeys.superAdmin);
      // Re-check under the locks: state may have changed while confirming.
      const current = await check(tx, params.issuer, subject, params.mode);
      if (!current.ok) return { kind: "refused", reason: current.reason };
      if (current.alreadyGranted) {
        return { kind: "already-granted", userId: current.target.userId };
      }
      // The confirmed person must still be the one being granted.
      if (current.target.userId !== preview.target.userId) {
        return { kind: "refused", reason: "NOT_CONFIRMED" };
      }
      await tx.superAdminGrant.create({
        data: {
          userId: current.target.userId,
          bootstrapSlot: params.mode === "bootstrap" ? true : null,
        },
      });
      await recordAudit(tx, cliAudit("admin:grant-super-admin"), {
        action: "super_admin.granted",
        targetType: "user",
        targetId: current.target.userId,
        metadata: { mode: params.mode },
      });
      return {
        kind: "granted",
        userId: current.target.userId,
        mode: params.mode,
      };
    });
  } catch (error) {
    // Defence in depth: the UNIQUE constraints are the final word.
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return { kind: "refused", reason: "SUPER_ADMIN_EXISTS" };
    }
    throw error;
  }
}

export const GRANT_EXIT_CODES = {
  granted: 0,
  "already-granted": 0,
  refused: 2,
} as const satisfies Record<GrantOutcome["kind"], number>;
