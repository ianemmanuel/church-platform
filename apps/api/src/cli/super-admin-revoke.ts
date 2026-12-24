/**
 * Revokes the SUPER_ADMIN role. Terminal only (`pnpm admin:revoke-super-admin`):
 * like the grant, there is no HTTP route or UI action for it.
 *
 * The target is identified by the PRIVILEGED Clerk application's issuer (from
 * apps/api/.env) and the Clerk user ID, never by email. The row in
 * `super_admin_grants` is deleted; effective authority is computed per request
 * from the database, so it ends on the account's next request.
 *
 * Safeguards:
 *   - The LAST OPERATIONAL SUPER_ADMIN can never be revoked: at least one
 *     other grant must belong to an account that is ACTIVE, privileged, not
 *     banned and not deleted. (Revoking a non-operational holder is allowed.)
 *   - Because a grant always remains, the bootstrap grant stays refused
 *     (`SUPER_ADMIN_EXISTS`) and `--additional` stays the way to add admins,
 *     even if the bootstrap row itself is the one revoked.
 *   - Idempotent: an account with no grant reports `not-granted`.
 *   - Every check is repeated inside the transaction under the identity and
 *     super-admin advisory locks, so concurrent grants/revocations cannot both
 *     pass the last-administrator check.
 *   - The revocation is recorded in the audit log, in the same transaction.
 */
import { cliAudit, recordAudit } from "../audit/audit.js";
import {
  ExternalIdentityStatus,
  IdentityDomain,
  UserStatus,
  type DatabaseClient,
  type Prisma,
} from "@repo/db";
import { lock, LockKeys } from "../infrastructure/advisory-locks.js";
import { CLERK_USER_ID_PATTERN } from "./super-admin-grant.js";

export type RevokeRefusal =
  | "INVALID_USER_ID"
  | "IDENTITY_NOT_FOUND"
  | "NOT_PRIVILEGED"
  | "LAST_SUPER_ADMIN"
  | "NOT_CONFIRMED";

export type RevokeOutcome =
  | { kind: "revoked"; userId: string }
  | { kind: "not-granted"; userId: string }
  | { kind: "refused"; reason: RevokeRefusal };

export interface RevokeTarget {
  subject: string;
  userId: string;
  name: string | null;
  email: string | null;
}

export const REVOKE_REFUSAL_MESSAGES: Record<RevokeRefusal, string> = {
  INVALID_USER_ID:
    "That is not a Clerk user ID. It starts with user_ (Clerk dashboard → privileged application → Users → the user → User ID).",
  IDENTITY_NOT_FOUND:
    "No synchronised account with that user ID exists in the PRIVILEGED Clerk application.",
  NOT_PRIVILEGED: "That identity is not a privileged (admin) identity.",
  LAST_SUPER_ADMIN:
    "This is the only operational SUPER_ADMIN (active, not banned, not deleted). Grant another one first with `pnpm admin:grant-super-admin <user_…> --additional`.",
  NOT_CONFIRMED: "Not confirmed. Nothing was changed.",
};

type Db = DatabaseClient | Prisma.TransactionClient;

type Checked =
  | { ok: true; target: RevokeTarget; granted: boolean }
  | { ok: false; reason: RevokeRefusal };

async function check(
  db: Db,
  issuer: string,
  subject: string,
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
  const target: RevokeTarget = {
    subject,
    userId: identity.userId,
    name:
      [identity.user.firstName, identity.user.lastName]
        .filter(Boolean)
        .join(" ") || null,
    email: identity.primaryEmail,
  };
  if (identity.user.superAdminGrant === null) {
    return { ok: true, target, granted: false };
  }
  const otherOperational = await db.superAdminGrant.count({
    where: {
      userId: { not: identity.userId },
      user: {
        domain: IdentityDomain.ADMIN,
        status: UserStatus.ACTIVE,
        externalIdentity: {
          is: {
            domain: IdentityDomain.ADMIN,
            status: ExternalIdentityStatus.ACTIVE,
            banned: false,
            deletedAt: null,
          },
        },
      },
    },
  });
  if (otherOperational === 0) return { ok: false, reason: "LAST_SUPER_ADMIN" };
  return { ok: true, target, granted: true };
}

export async function revokeSuperAdmin(
  db: DatabaseClient,
  params: {
    /** Issuer of the PRIVILEGED Clerk application, from server config. */
    issuer: string;
    subject: string;
    /** Shows the target and asks for explicit confirmation. */
    confirm: (target: RevokeTarget) => Promise<boolean>;
  },
): Promise<RevokeOutcome> {
  const subject = params.subject.trim();
  if (!CLERK_USER_ID_PATTERN.test(subject)) {
    return { kind: "refused", reason: "INVALID_USER_ID" };
  }
  const preview = await check(db, params.issuer, subject);
  if (!preview.ok) return { kind: "refused", reason: preview.reason };
  if (!preview.granted) {
    return { kind: "not-granted", userId: preview.target.userId };
  }
  if (!(await params.confirm(preview.target))) {
    return { kind: "refused", reason: "NOT_CONFIRMED" };
  }

  return db.$transaction(async (tx): Promise<RevokeOutcome> => {
    await lock(tx, LockKeys.identity(params.issuer, subject));
    await lock(tx, LockKeys.superAdmin);
    // Re-check under the locks: state may have changed while confirming.
    const current = await check(tx, params.issuer, subject);
    if (!current.ok) return { kind: "refused", reason: current.reason };
    if (!current.granted) {
      return { kind: "not-granted", userId: current.target.userId };
    }
    // The confirmed person must still be the one being revoked.
    if (current.target.userId !== preview.target.userId) {
      return { kind: "refused", reason: "NOT_CONFIRMED" };
    }
    await tx.superAdminGrant.deleteMany({
      where: { userId: current.target.userId },
    });
    await recordAudit(tx, cliAudit("admin:revoke-super-admin"), {
      action: "super_admin.revoked",
      targetType: "user",
      targetId: current.target.userId,
    });
    return { kind: "revoked", userId: current.target.userId };
  });
}

export const REVOKE_EXIT_CODES = {
  revoked: 0,
  "not-granted": 0,
  refused: 2,
} as const satisfies Record<RevokeOutcome["kind"], number>;
