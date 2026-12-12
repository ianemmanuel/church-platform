/**
 * Resolves a VERIFIED public identity (issuer + subject from the token the
 * public verifier accepted) into the internal member. The counterpart of
 * authorization/principal.ts for the public application: members have no
 * roles or permissions, only ownership of their own data.
 *
 * Request-scoped, no cache: a suspension, ban or deletion applies to the
 * next request even though the Clerk token is still valid.
 */
import { IdentityDomain, type DatabaseClient, type Prisma } from "@repo/db";
import type { AccountStatus } from "@repo/types";
import { accountStatusOf } from "../authorization/principal.js";
import { AppError } from "../http/errors.js";

export interface Member {
  userId: string;
  issuer: string;
  subject: string;
}

export type MemberResolution =
  | { kind: "active"; member: Member }
  /** The webhook has not created the account yet; the client may retry. */
  | { kind: "not_synced" }
  | {
      kind: "inactive";
      status: Exclude<AccountStatus, "ACTIVE" | "NOT_SYNCED">;
    }
  | { kind: "wrong_domain" };

export async function resolveMember(
  db: DatabaseClient | Prisma.TransactionClient,
  identity: { issuer: string; subject: string },
): Promise<MemberResolution> {
  const row = await db.externalIdentity.findUnique({
    where: {
      issuer_subject: { issuer: identity.issuer, subject: identity.subject },
    },
    include: { user: { select: { id: true, status: true } } },
  });
  if (row === null) return { kind: "not_synced" };
  if (row.domain !== IdentityDomain.PUBLIC) return { kind: "wrong_domain" };
  const status = accountStatusOf(row, row.user);
  if (status !== "ACTIVE") {
    return {
      kind: "inactive",
      status: status as Exclude<AccountStatus, "ACTIVE" | "NOT_SYNCED">,
    };
  }
  return {
    kind: "active",
    member: {
      userId: row.user.id,
      issuer: identity.issuer,
      subject: identity.subject,
    },
  };
}

export const notSynced = () =>
  new AppError(
    403,
    "NOT_SYNCED",
    "Your account is still being set up. Try again in a moment.",
  );
export const accountInactive = () =>
  new AppError(403, "ACCOUNT_INACTIVE", "This account cannot be used.");

export function requireActive(resolution: MemberResolution): Member {
  switch (resolution.kind) {
    case "active":
      return resolution.member;
    case "not_synced":
      throw notSynced();
    case "inactive":
      throw accountInactive();
    case "wrong_domain":
      throw new AppError(403, "FORBIDDEN", "This account cannot be used here.");
  }
}
