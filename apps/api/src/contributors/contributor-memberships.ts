/**
 * The CONTRIBUTOR role: one current membership per user (UNIQUE
 * current_user_id + CHECK, see migration 20261210300000). Internal building
 * blocks: callers authorize first (administration service) or are the
 * verified invitation-acceptance path.
 */
import { recordAudit, type AuditContext } from "../audit/audit.js";
import { ContributorStatus, type Prisma } from "@repo/db";
import { lock, LockKeys } from "../infrastructure/advisory-locks.js";
import { isEligibleForOffice } from "../pastor/pastor-appointments.js";

type Transaction = Prisma.TransactionClient;

export type MembershipActivation = "created" | "existing" | "ineligible";

/**
 * Makes an eligible privileged user a Contributor (ACTIVE, no permissions).
 * An existing current membership (ACTIVE or SUSPENDED) is left unchanged:
 * acceptance never reactivates a suspended Contributor.
 */
export async function activateContributorMembership(
  tx: Transaction,
  params: { userId: string; audit: AuditContext; invitationId?: string },
): Promise<MembershipActivation> {
  await lock(tx, LockKeys.roles(params.userId));
  if (!(await isEligibleForOffice(tx, params.userId))) return "ineligible";
  const current = await tx.contributorMembership.findUnique({
    where: { currentUserId: params.userId },
  });
  if (current !== null) return "existing";
  await tx.contributorMembership.create({
    data: {
      userId: params.userId,
      currentUserId: params.userId,
      status: ContributorStatus.ACTIVE,
      invitationId: params.invitationId ?? null,
    },
  });
  await recordAudit(tx, params.audit, {
    action: "contributor.added",
    targetType: "user",
    targetId: params.userId,
    metadata:
      params.invitationId === undefined
        ? {}
        : { invitationId: params.invitationId },
  });
  return "created";
}
