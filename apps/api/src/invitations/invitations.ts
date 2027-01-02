/**
 * Backend-owned Pastor and Contributor invitations into the PRIVILEGED Clerk
 * application. Internal building block: HTTP reaches it only through the
 * permission-checked administration service (authorization/administration.ts),
 * which fixes the purpose per route (pastor.appoint / contributors.invite).
 *
 * Lifecycle (invitations.status):
 *   SENDING ──Clerk created──▶ PENDING ──accepted + verified──▶ ACCEPTED
 *      │                          ├──▶ REVOKED (by us; Clerk revoke retried)
 *      │                          ├──▶ EXPIRED (Clerk reports it)
 *      └──▶ FAILED (account exists, Clerk refused, never created, mismatch)
 *
 * Local first: the row (and, for a Pastor, the PENDING appointment) is
 * committed BEFORE Clerk is called, so a crash can never leave a Clerk
 * invitation the database does not know about. Clerk and PostgreSQL are not
 * atomic together; anything left uncertain (SENDING) is settled by
 * `reconcile()`.
 *
 * Correlation (acceptance) needs ALL of:
 *   1. a signature-verified `user.created/updated` on the ADMIN webhook route
 *      whose public metadata carries this row's id (an opaque reference that
 *      only the backend can set) — recorded as a "claim" by that identity;
 *   2. Clerk's Backend API reporting THIS row's Clerk invitation id as
 *      `accepted`;
 *   3. the claiming identity being the privileged issuer's, not deleted, and
 *      its verified primary email equal to the invited address (a
 *      consistency check, never the link);
 *   4. the row still PENDING (not revoked, expired, failed or consumed).
 * Only then does the row become ACCEPTED, and, in the same transaction, a
 * Pastor appointment ACTIVE or a Contributor membership created (with NO
 * permissions: those are assigned afterwards by someone authorized), and the
 * name on the invitation becomes the account's official name. The
 * invitation's purpose, fixed by the backend when it was created, is the
 * only thing that decides which role acceptance confers.
 *
 * Authorization: these are internal building blocks. HTTP callers go through
 * the administration service, which checks permissions first.
 */
import { recordAudit, type AuditContext } from "../audit/audit.js";
import { isClerkAPIResponseError } from "@clerk/backend/errors";
import { validateOfficialName } from "@repo/content";
import {
  IdentityDomain,
  InvitationFailureReason,
  InvitationPurpose,
  InvitationStatus,
  PastorAppointmentEndReason,
  Prisma,
  UserStatus,
  type DatabaseClient,
} from "@repo/db";
import {
  invitationRedirectUrl,
  normalizeEmail,
  type PrivilegedClerkApi,
} from "../clerk/privileged-clerk-api.js";
import {
  activateContributorMembership,
  type MembershipActivation,
} from "../contributors/contributor-memberships.js";
import { lock, LockKeys } from "../infrastructure/advisory-locks.js";
import type { Logger } from "../infrastructure/logger.js";
import {
  activatePendingAppointment,
  cancelPendingAppointment,
  createPendingAppointment,
  PastorAppointmentError,
  type ActivationOutcome,
} from "../pastor/pastor-appointments.js";

type Transaction = Prisma.TransactionClient;
type InvitationRow = NonNullable<
  Awaited<ReturnType<Transaction["invitation"]["findUnique"]>>
>;

export const INVITATION_EXPIRES_IN_DAYS = 7;
/** SENDING rows younger than this may still be in flight; reconcile skips them. */
const DEFAULT_SENDING_GRACE_MS = 2 * 60_000;

export type InvitationErrorCode =
  | "INVALID_EMAIL"
  | "INVALID_NAME"
  | "OUTSTANDING_INVITATION_EXISTS"
  | "ACTIVE_PASTOR_EXISTS"
  | "PENDING_APPOINTMENT_EXISTS"
  | "CLERK_NOT_CONFIGURED"
  | "NOT_FOUND"
  | "NOT_REVOCABLE";

export class InvitationError extends Error {
  constructor(readonly code: InvitationErrorCode) {
    super(`Invitation refused: ${code}`);
    this.name = "InvitationError";
  }
}

export type CreateInvitationResult =
  | { status: "pending"; invitationId: string }
  /** The address already has a privileged account: appoint it directly. */
  | { status: "account-exists"; invitationId: string }
  | { status: "rejected"; invitationId: string; clerkErrorCodes: string[] }
  | { status: "clerk-unavailable"; invitationId: string }
  /** Outcome at Clerk unknown; reconcile() settles it. */
  | { status: "unconfirmed"; invitationId: string };

export type AcceptanceResult =
  | {
      status: "accepted";
      appointment: ActivationOutcome | "not-applicable";
      contributor: MembershipActivation | "not-applicable";
    }
  | { status: "not-ready" }
  | { status: "awaiting-clerk" }
  | { status: "clerk-unavailable" }
  | { status: "mismatch" };

export type ClaimResult =
  | { kind: "claimed"; invitationId: string }
  | { kind: "ignored" }
  | { kind: "mismatch"; invitationId: string };

export interface InvitationServiceDeps {
  db: DatabaseClient;
  /** Privileged Clerk application only. Undefined: invitations unavailable. */
  clerk: PrivilegedClerkApi | undefined;
  adminAppOrigin: string;
  /** Issuer of the privileged Clerk application. */
  adminIssuer: string;
  logger: Logger;
  now?: () => Date;
  sendingGraceMs?: number;
}

const OUTSTANDING = [
  InvitationStatus.SENDING,
  InvitationStatus.PENDING,
] as const;
const isOutstanding = (status: InvitationStatus) =>
  (OUTSTANDING as readonly InvitationStatus[]).includes(status);

const outstandingKeyFor = (purpose: InvitationPurpose, email: string) =>
  purpose === InvitationPurpose.PASTOR ? "PASTOR" : `CONTRIBUTOR:${email}`;

const appointmentReasonFor: Record<
  "FAILED" | "REVOKED" | "EXPIRED",
  PastorAppointmentEndReason
> = {
  FAILED: PastorAppointmentEndReason.INVITATION_FAILED,
  REVOKED: PastorAppointmentEndReason.INVITATION_REVOKED,
  EXPIRED: PastorAppointmentEndReason.INVITATION_EXPIRED,
};

const closedAction = {
  FAILED: "invitation.failed",
  REVOKED: "invitation.revoked",
  EXPIRED: "invitation.expired",
} as const;

/** Closes an outstanding invitation. Caller holds the invitation lock. */
async function close(
  tx: Transaction,
  invitation: InvitationRow,
  status: "FAILED" | "REVOKED" | "EXPIRED",
  at: Date,
  audit: AuditContext,
  failureReason?: InvitationFailureReason,
): Promise<void> {
  await tx.invitation.update({
    where: { id: invitation.id },
    data: {
      status,
      outstandingKey: null,
      ...(status === "REVOKED" ? { revokedAt: at } : {}),
      ...(failureReason === undefined ? {} : { failureReason }),
    },
  });
  await recordAudit(tx, audit, {
    action: closedAction[status],
    targetType: "invitation",
    targetId: invitation.id,
    metadata: {
      purpose: invitation.purpose,
      ...(failureReason === undefined ? {} : { reason: failureReason }),
    },
  });
  if (invitation.purpose === InvitationPurpose.PASTOR) {
    await cancelPendingAppointment(
      tx,
      invitation.id,
      appointmentReasonFor[status],
      at,
    );
  }
}

/**
 * Called by webhook synchronisation, inside its transaction, when a
 * privileged identity's verified profile carries an invitation reference.
 * Records the claim only; it grants nothing.
 */
export async function claimInvitation(
  tx: Transaction,
  params: {
    invitationRef: string;
    identityId: string;
    at: Date;
    audit: AuditContext;
  },
): Promise<ClaimResult> {
  await lock(tx, LockKeys.invitation(params.invitationRef));
  const invitation = await tx.invitation.findUnique({
    where: { id: params.invitationRef },
  });
  if (invitation === null || !isOutstanding(invitation.status))
    return { kind: "ignored" };

  if (invitation.claimedIdentityId === null) {
    await tx.invitation.update({
      where: { id: invitation.id },
      data: { claimedIdentityId: params.identityId, claimedAt: params.at },
    });
    return { kind: "claimed", invitationId: invitation.id };
  }
  if (invitation.claimedIdentityId === params.identityId) {
    return { kind: "claimed", invitationId: invitation.id };
  }
  // Two different accounts claim one invitation: fail closed, grant nothing.
  await close(
    tx,
    invitation,
    "FAILED",
    params.at,
    params.audit,
    InvitationFailureReason.CORRELATION_MISMATCH,
  );
  return { kind: "mismatch", invitationId: invitation.id };
}

export interface InvitationService {
  createInvitation(params: {
    purpose: InvitationPurpose;
    email: string;
    /** The invitee's official name; kept here, never sent to Clerk. */
    name: { firstName: unknown; lastName: unknown };
    audit: AuditContext;
    /** Pastor only: replace the currently active Pastor on acceptance. */
    replaceActivePastor?: boolean;
  }): Promise<CreateInvitationResult>;
  revokeInvitation(
    invitationId: string,
    audit: AuditContext,
  ): Promise<{ clerk: "revoked" | "retry-pending" | "not-created" }>;
  confirmAcceptance(
    invitationId: string,
    audit: AuditContext,
  ): Promise<AcceptanceResult>;
  reconcile(audit: AuditContext): Promise<ReconcileSummary>;
}

export interface ReconcileSummary {
  adopted: number;
  failed: number;
  accepted: number;
  revoked: number;
  expired: number;
  clerkRevokesRetried: number;
  skipped: number;
}

export function createInvitationService(
  deps: InvitationServiceDeps,
): InvitationService {
  const { db, logger } = deps;
  const now = deps.now ?? (() => new Date());
  const log = logger.child({ component: "invitations" });

  const requireClerk = (): PrivilegedClerkApi => {
    if (deps.clerk === undefined)
      throw new InvitationError("CLERK_NOT_CONFIGURED");
    return deps.clerk;
  };

  /** Locks, re-reads and closes if still outstanding. */
  const closeById = (
    invitationId: string,
    status: "FAILED" | "REVOKED" | "EXPIRED",
    audit: AuditContext,
    failureReason?: InvitationFailureReason,
  ) =>
    db.$transaction(async (tx) => {
      await lock(tx, LockKeys.invitation(invitationId));
      const row = await tx.invitation.findUnique({
        where: { id: invitationId },
      });
      if (row === null || !isOutstanding(row.status)) return false;
      await close(tx, row, status, now(), audit, failureReason);
      return true;
    });

  /** Finds this row's Clerk invitation (by id, else by our reference). */
  const findAtClerk = async (row: InvitationRow) => {
    const list = await requireClerk().listInvitations({ query: row.email });
    return list.find((c) =>
      row.clerkInvitationId !== null
        ? c.id === row.clerkInvitationId
        : c.invitationRef === row.id,
    );
  };

  const service: InvitationService = {
    async createInvitation({
      purpose,
      email: rawEmail,
      name: rawName,
      replaceActivePastor = false,
      audit,
    }) {
      const email = normalizeEmail(rawEmail);
      if (email === undefined) throw new InvitationError("INVALID_EMAIL");
      const name = validateOfficialName(rawName);
      if (!name.ok) throw new InvitationError("INVALID_NAME");
      const clerk = requireClerk();

      // 1. Local record first (and the PENDING appointment for a Pastor).
      let invitationId: string;
      try {
        invitationId = await db.$transaction(async (tx) => {
          const row = await tx.invitation.create({
            data: {
              purpose,
              email,
              ...name.value,
              status: InvitationStatus.SENDING,
              outstandingKey: outstandingKeyFor(purpose, email),
            },
          });
          await recordAudit(tx, audit, {
            action: "invitation.created",
            targetType: "invitation",
            targetId: row.id,
            metadata: { purpose },
          });
          if (purpose === InvitationPurpose.PASTOR) {
            await createPendingAppointment(tx, {
              invitationId: row.id,
              replaceActive: replaceActivePastor,
            });
          }
          return row.id;
        });
      } catch (error) {
        if (error instanceof PastorAppointmentError) {
          if (
            error.code === "ACTIVE_PASTOR_EXISTS" ||
            error.code === "PENDING_APPOINTMENT_EXISTS"
          ) {
            throw new InvitationError(error.code);
          }
        }
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === "P2002"
        ) {
          throw new InvitationError("OUTSTANDING_INVITATION_EXISTS");
        }
        throw error;
      }

      // 2. Existing privileged account: no invitation (appoint it directly).
      try {
        if ((await clerk.countUsersWithEmail(email)) > 0) {
          await closeById(
            invitationId,
            "FAILED",
            audit,
            InvitationFailureReason.ACCOUNT_EXISTS,
          );
          log.info(
            { invitationId, purpose },
            "Invitation not sent: account exists",
          );
          return { status: "account-exists", invitationId };
        }
      } catch (error) {
        await closeById(
          invitationId,
          "FAILED",
          audit,
          InvitationFailureReason.CLERK_UNAVAILABLE,
        );
        log.warn(
          { invitationId, errorName: errorName(error) },
          "Invitation not sent: Clerk unavailable",
        );
        return { status: "clerk-unavailable", invitationId };
      }

      // 3. Create at Clerk with only our opaque reference.
      let clerkInvitationId: string;
      try {
        ({ id: clerkInvitationId } = await clerk.createInvitation({
          email,
          redirectUrl: invitationRedirectUrl(deps.adminAppOrigin),
          invitationRef: invitationId,
          expiresInDays: INVITATION_EXPIRES_IN_DAYS,
        }));
      } catch (error) {
        if (isClerkAPIResponseError(error) && error.status < 500) {
          // Definitive refusal: nothing was created.
          const clerkErrorCodes = error.errors.map((e) => e.code);
          await closeById(
            invitationId,
            "FAILED",
            audit,
            InvitationFailureReason.CLERK_REJECTED,
          );
          log.warn(
            { invitationId, status: error.status, clerkErrorCodes },
            "Clerk refused the invitation",
          );
          return { status: "rejected", invitationId, clerkErrorCodes };
        }
        // Timeout / 5xx: it may or may not exist at Clerk. Leave SENDING.
        log.warn(
          { invitationId, errorName: errorName(error) },
          "Invitation outcome unknown; reconcile will settle it",
        );
        return { status: "unconfirmed", invitationId };
      }

      // 4. Record the Clerk id; SENDING → PENDING.
      try {
        const expiresAt = new Date(
          now().getTime() + INVITATION_EXPIRES_IN_DAYS * 86_400_000,
        );
        const promoted = await db.$transaction(async (tx) => {
          await lock(tx, LockKeys.invitation(invitationId));
          await tx.invitation.update({
            where: { id: invitationId },
            data: { clerkInvitationId, expiresAt },
          });
          const { count } = await tx.invitation.updateMany({
            where: { id: invitationId, status: InvitationStatus.SENDING },
            data: { status: InvitationStatus.PENDING },
          });
          return count === 1;
        });
        if (!promoted) {
          // Revoked while we were sending: make sure Clerk agrees.
          await clerk
            .revokeInvitation(clerkInvitationId)
            .catch(() => undefined);
          return { status: "unconfirmed", invitationId };
        }
      } catch (error) {
        log.error(
          { invitationId, errorName: errorName(error) },
          "Invitation sent but not recorded; reconcile will adopt it",
        );
        return { status: "unconfirmed", invitationId };
      }
      log.info({ invitationId, purpose }, "Invitation sent");
      return { status: "pending", invitationId };
    },

    async revokeInvitation(invitationId, audit) {
      // Local first: from here on, an acceptance can never be honoured.
      const row = await db.$transaction(async (tx) => {
        await lock(tx, LockKeys.invitation(invitationId));
        const found = await tx.invitation.findUnique({
          where: { id: invitationId },
        });
        if (found === null) throw new InvitationError("NOT_FOUND");
        if (!isOutstanding(found.status))
          throw new InvitationError("NOT_REVOCABLE");
        await close(tx, found, "REVOKED", now(), audit);
        return found;
      });
      if (row.clerkInvitationId === null) return { clerk: "not-created" };
      try {
        await requireClerk().revokeInvitation(row.clerkInvitationId);
        log.info({ invitationId }, "Invitation revoked");
        return { clerk: "revoked" };
      } catch (error) {
        log.warn(
          { invitationId, errorName: errorName(error) },
          "Clerk revoke failed; reconcile will retry",
        );
        return { clerk: "retry-pending" };
      }
    },

    async confirmAcceptance(invitationId, audit) {
      const row = await db.invitation.findUnique({
        where: { id: invitationId },
      });
      if (
        row?.status !== InvitationStatus.PENDING ||
        row.claimedIdentityId === null ||
        row.clerkInvitationId === null
      ) {
        return { status: "not-ready" };
      }
      // Clerk must confirm that THIS invitation was accepted.
      let acceptedAtClerk: boolean;
      try {
        const accepted = await requireClerk().listInvitations({
          status: "accepted",
          query: row.email,
        });
        acceptedAtClerk = accepted.some(
          (c) => c.id === row.clerkInvitationId && c.status === "accepted",
        );
      } catch (error) {
        log.warn(
          { invitationId, errorName: errorName(error) },
          "Could not confirm acceptance with Clerk",
        );
        return { status: "clerk-unavailable" };
      }
      if (!acceptedAtClerk) return { status: "awaiting-clerk" };
      const claimedIdentityId = row.claimedIdentityId;

      const result = await db.$transaction(
        async (tx): Promise<AcceptanceResult> => {
          await lock(tx, LockKeys.invitation(invitationId));
          const current = await tx.invitation.findUnique({
            where: { id: invitationId },
          });
          if (
            current?.status !== InvitationStatus.PENDING ||
            current.claimedIdentityId !== claimedIdentityId ||
            current.clerkInvitationId !== row.clerkInvitationId
          ) {
            return { status: "not-ready" };
          }
          const identity = await tx.externalIdentity.findUnique({
            where: { id: claimedIdentityId },
            include: { user: true },
          });
          const consistent =
            identity !== null &&
            identity.domain === IdentityDomain.ADMIN &&
            identity.issuer === deps.adminIssuer &&
            identity.deletedAt === null &&
            identity.primaryEmail?.toLowerCase() === current.email &&
            identity.user.status === UserStatus.ACTIVE;
          if (!consistent) {
            await close(
              tx,
              current,
              "FAILED",
              now(),
              audit,
              InvitationFailureReason.CORRELATION_MISMATCH,
            );
            return { status: "mismatch" };
          }
          const at = now();
          await tx.invitation.update({
            where: { id: current.id },
            data: {
              status: InvitationStatus.ACCEPTED,
              outstandingKey: null,
              acceptedUserId: identity.userId,
              acceptedAt: at,
            },
          });
          await recordAudit(tx, audit, {
            action: "invitation.accepted",
            targetType: "invitation",
            targetId: current.id,
            metadata: {
              purpose: current.purpose,
              acceptedUserId: identity.userId,
            },
          });
          const isPastor = current.purpose === InvitationPurpose.PASTOR;
          const appointment = isPastor
            ? await activatePendingAppointment(tx, {
                invitationId: current.id,
                userId: identity.userId,
                at,
                audit,
              })
            : "not-applicable";
          const contributor = isPastor
            ? "not-applicable"
            : await activateContributorMembership(tx, {
                userId: identity.userId,
                invitationId: current.id,
                audit,
              });
          if (
            (appointment === "activated" || contributor === "created") &&
            current.firstName !== null &&
            current.lastName !== null
          ) {
            await tx.user.update({
              where: { id: identity.userId },
              data: {
                officialFirstName: current.firstName,
                officialLastName: current.lastName,
              },
            });
          }
          return { status: "accepted", appointment, contributor };
        },
      );
      log.info({ invitationId, ...result }, "Invitation acceptance processed");
      return result;
    },

    async reconcile(audit) {
      const summary: ReconcileSummary = {
        adopted: 0,
        failed: 0,
        accepted: 0,
        revoked: 0,
        expired: 0,
        clerkRevokesRetried: 0,
        skipped: 0,
      };
      const graceMs = deps.sendingGraceMs ?? DEFAULT_SENDING_GRACE_MS;
      const rows = await db.invitation.findMany({
        where: {
          OR: [
            { status: { in: [...OUTSTANDING] } },
            {
              status: InvitationStatus.REVOKED,
              revokedAt: { gte: new Date(now().getTime() - 31 * 86_400_000) },
            },
          ],
        },
        orderBy: { createdAt: "asc" },
      });

      for (const row of rows) {
        try {
          if (
            row.status === InvitationStatus.SENDING &&
            now().getTime() - row.createdAt.getTime() < graceMs
          ) {
            summary.skipped += 1;
            continue;
          }
          const atClerk = await findAtClerk(row);

          if (row.status === InvitationStatus.REVOKED) {
            if (atClerk?.status === "pending") {
              await requireClerk().revokeInvitation(atClerk.id);
              summary.clerkRevokesRetried += 1;
            }
            continue;
          }

          if (row.status === InvitationStatus.SENDING) {
            if (atClerk === undefined) {
              if (
                await closeById(
                  row.id,
                  "FAILED",
                  audit,
                  InvitationFailureReason.NOT_CREATED_AT_CLERK,
                )
              ) {
                summary.failed += 1;
              }
              continue;
            }
            await db.$transaction(async (tx) => {
              await lock(tx, LockKeys.invitation(row.id));
              await tx.invitation.updateMany({
                where: { id: row.id, status: InvitationStatus.SENDING },
                data: {
                  status: InvitationStatus.PENDING,
                  clerkInvitationId: atClerk.id,
                  expiresAt: new Date(
                    row.createdAt.getTime() +
                      INVITATION_EXPIRES_IN_DAYS * 86_400_000,
                  ),
                },
              });
            });
            summary.adopted += 1;
          }

          if (
            atClerk?.status === "revoked" &&
            (await closeById(row.id, "REVOKED", audit))
          ) {
            summary.revoked += 1;
          } else if (
            atClerk?.status === "expired" &&
            (await closeById(row.id, "EXPIRED", audit))
          ) {
            summary.expired += 1;
          } else if (atClerk?.status === "accepted") {
            const result = await service.confirmAcceptance(row.id, audit);
            if (result.status === "accepted") summary.accepted += 1;
          }
        } catch (error) {
          summary.skipped += 1;
          log.warn(
            { invitationId: row.id, errorName: errorName(error) },
            "Reconciliation skipped an invitation",
          );
        }
      }
      log.info(summary, "Invitation reconciliation finished");
      return summary;
    },
  };
  return service;
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : typeof error;
}
