/**
 * The Pastor office. Internal building block: HTTP reaches it only through
 * the administration service, which requires `pastor.appoint` (SUPER_ADMIN).
 *
 * Invariants (PostgreSQL-enforced, see the migration):
 *   - at most one ACTIVE appointment (UNIQUE office_slot = 'ACTIVE');
 *   - at most one PENDING appointment (UNIQUE office_slot = 'PENDING');
 *   - office_slot always matches status (CHECK);
 *   - ACTIVE/ENDED appointments always name a user (CHECK).
 * Every transition also runs under the pastor-office advisory lock, so
 * concurrent attempts are serialised and fail with a clear error instead of
 * a constraint violation.
 */
import { recordAudit, type AuditContext } from "../audit/audit.js";
import {
  ExternalIdentityStatus,
  IdentityDomain,
  PastorAppointmentEndReason,
  PastorAppointmentStatus,
  PastorOfficeSlot,
  Prisma,
  UserStatus,
  type DatabaseClient,
} from "@repo/db";
import { lock, LockKeys } from "../infrastructure/advisory-locks.js";

type Transaction = Prisma.TransactionClient;

async function auditOffice(
  tx: Transaction,
  audit: AuditContext,
  action:
    "pastor.appointed" | "pastor.removed" | "pastor.appointment_cancelled",
  userId: string | null,
  metadata: Record<string, string>,
): Promise<void> {
  await recordAudit(tx, audit, {
    action,
    targetType: "user",
    targetId: userId,
    metadata,
  });
}

export type PastorAppointmentErrorCode =
  | "ACTIVE_PASTOR_EXISTS"
  | "PENDING_APPOINTMENT_EXISTS"
  | "USER_NOT_ELIGIBLE"
  | "ALREADY_PASTOR"
  | "NOT_ACTIVE";

export class PastorAppointmentError extends Error {
  constructor(readonly code: PastorAppointmentErrorCode) {
    super(`Pastor appointment refused: ${code}`);
    this.name = "PastorAppointmentError";
  }
}

const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError &&
  error.code === "P2002";

/** A privileged, active user whose Clerk account is neither banned nor deleted. */
export async function isEligibleForOffice(
  tx: Transaction,
  userId: string,
): Promise<boolean> {
  const user = await tx.user.findUnique({
    where: { id: userId },
    include: { externalIdentity: true },
  });
  return (
    user !== null &&
    user.domain === IdentityDomain.ADMIN &&
    user.status === UserStatus.ACTIVE &&
    user.externalIdentity?.status === ExternalIdentityStatus.ACTIVE
  );
}

export const findActiveAppointment = (tx: Transaction | DatabaseClient) =>
  tx.pastorAppointment.findUnique({
    where: { officeSlot: PastorOfficeSlot.ACTIVE },
  });

async function endAppointment(
  tx: Transaction,
  appointmentId: string,
  reason: PastorAppointmentEndReason,
  at: Date,
  audit: AuditContext,
): Promise<void> {
  const ended = await tx.pastorAppointment.update({
    where: { id: appointmentId },
    data: {
      status: PastorAppointmentStatus.ENDED,
      officeSlot: null,
      endedAt: at,
      endReason: reason,
    },
  });
  await auditOffice(tx, audit, "pastor.removed", ended.userId, {
    appointmentId,
    reason,
  });
}

/**
 * Appoints an EXISTING privileged user directly (no invitation), e.g. the
 * case where the intended Pastor already has an admin account.
 * `replaceActive: true` ends the current Pastor's appointment in the same
 * transaction; without it, an active Pastor makes this fail.
 */
export async function appointPastor(
  db: DatabaseClient,
  params: {
    userId: string;
    audit: AuditContext;
    replaceActive?: boolean;
    now?: Date;
  },
): Promise<{
  appointmentId: string;
  replacedAppointmentId: string | undefined;
}> {
  const at = params.now ?? new Date();
  try {
    return await db.$transaction(async (tx) => {
      await lock(tx, LockKeys.pastorOffice);
      if (!(await isEligibleForOffice(tx, params.userId))) {
        throw new PastorAppointmentError("USER_NOT_ELIGIBLE");
      }
      const active = await findActiveAppointment(tx);
      if (active !== null && active.userId === params.userId) {
        throw new PastorAppointmentError("ALREADY_PASTOR");
      }
      if (active !== null && params.replaceActive !== true) {
        throw new PastorAppointmentError("ACTIVE_PASTOR_EXISTS");
      }
      if (active !== null) {
        await endAppointment(
          tx,
          active.id,
          PastorAppointmentEndReason.REPLACED,
          at,
          params.audit,
        );
      }
      const created = await tx.pastorAppointment.create({
        data: {
          status: PastorAppointmentStatus.ACTIVE,
          officeSlot: PastorOfficeSlot.ACTIVE,
          userId: params.userId,
          replacesAppointmentId: active?.id ?? null,
          activatedAt: at,
        },
      });
      await auditOffice(tx, params.audit, "pastor.appointed", params.userId, {
        appointmentId: created.id,
      });
      return { appointmentId: created.id, replacedAppointmentId: active?.id };
    });
  } catch (error) {
    // Defence in depth: the UNIQUE slot is the final word.
    if (isUniqueViolation(error))
      throw new PastorAppointmentError("ACTIVE_PASTOR_EXISTS");
    throw error;
  }
}

/** Ends the active appointment; the row stays as history. */
export async function endActivePastorAppointment(
  db: DatabaseClient,
  params: {
    audit: AuditContext;
    reason?: PastorAppointmentEndReason;
    now?: Date;
  },
): Promise<{ appointmentId: string }> {
  return db.$transaction(async (tx) => {
    await lock(tx, LockKeys.pastorOffice);
    const active = await findActiveAppointment(tx);
    if (active === null) throw new PastorAppointmentError("NOT_ACTIVE");
    await endAppointment(
      tx,
      active.id,
      params.reason ?? PastorAppointmentEndReason.ENDED_BY_ADMINISTRATOR,
      params.now ?? new Date(),
      params.audit,
    );
    return { appointmentId: active.id };
  });
}

/**
 * Creates the PENDING appointment that accompanies a Pastor invitation.
 * Runs inside the invitation-creation transaction.
 */
export async function createPendingAppointment(
  tx: Transaction,
  params: { invitationId: string; replaceActive: boolean },
): Promise<void> {
  await lock(tx, LockKeys.pastorOffice);
  const active = await findActiveAppointment(tx);
  if (active !== null && !params.replaceActive) {
    throw new PastorAppointmentError("ACTIVE_PASTOR_EXISTS");
  }
  const pending = await tx.pastorAppointment.findUnique({
    where: { officeSlot: PastorOfficeSlot.PENDING },
  });
  if (pending !== null)
    throw new PastorAppointmentError("PENDING_APPOINTMENT_EXISTS");
  await tx.pastorAppointment.create({
    data: {
      status: PastorAppointmentStatus.PENDING,
      officeSlot: PastorOfficeSlot.PENDING,
      invitationId: params.invitationId,
      replacesAppointmentId: active?.id ?? null,
    },
  });
}

/** Invitation revoked/expired/failed: the pending appointment never happens. */
export async function cancelPendingAppointment(
  tx: Transaction,
  invitationId: string,
  reason: PastorAppointmentEndReason,
  at: Date,
): Promise<void> {
  await lock(tx, LockKeys.pastorOffice);
  await tx.pastorAppointment.updateMany({
    where: { invitationId, status: PastorAppointmentStatus.PENDING },
    data: {
      status: PastorAppointmentStatus.CANCELLED,
      officeSlot: null,
      endedAt: at,
      endReason: reason,
    },
  });
}

export type ActivationOutcome =
  "activated" | "conflict" | "ineligible" | "no-pending-appointment";

/**
 * Accepted Pastor invitation → the pending appointment becomes ACTIVE.
 * It may replace only the appointment that was active when the invitation
 * was created (recorded then, explicitly). If a different Pastor is active
 * now, nothing is replaced: the appointment is cancelled as a conflict.
 */
export async function activatePendingAppointment(
  tx: Transaction,
  params: {
    invitationId: string;
    userId: string;
    at: Date;
    audit: AuditContext;
  },
): Promise<ActivationOutcome> {
  await lock(tx, LockKeys.pastorOffice);
  const pending = await tx.pastorAppointment.findFirst({
    where: {
      invitationId: params.invitationId,
      status: PastorAppointmentStatus.PENDING,
    },
  });
  if (pending === null) return "no-pending-appointment";

  const active = await findActiveAppointment(tx);
  const eligible = await isEligibleForOffice(tx, params.userId);
  const conflict =
    active !== null && active.id !== pending.replacesAppointmentId;
  if (!eligible || conflict) {
    await tx.pastorAppointment.update({
      where: { id: pending.id },
      data: {
        status: PastorAppointmentStatus.CANCELLED,
        officeSlot: null,
        userId: params.userId,
        endedAt: params.at,
        endReason: conflict
          ? PastorAppointmentEndReason.CONFLICTING_ACTIVE_PASTOR
          : PastorAppointmentEndReason.INVITATION_FAILED,
      },
    });
    await auditOffice(
      tx,
      params.audit,
      "pastor.appointment_cancelled",
      params.userId,
      {
        appointmentId: pending.id,
        reason: conflict ? "CONFLICTING_ACTIVE_PASTOR" : "INELIGIBLE",
      },
    );
    return conflict ? "conflict" : "ineligible";
  }
  if (active !== null) {
    await endAppointment(
      tx,
      active.id,
      PastorAppointmentEndReason.REPLACED,
      params.at,
      params.audit,
    );
  }
  await tx.pastorAppointment.update({
    where: { id: pending.id },
    data: {
      status: PastorAppointmentStatus.ACTIVE,
      officeSlot: PastorOfficeSlot.ACTIVE,
      userId: params.userId,
      activatedAt: params.at,
    },
  });
  await auditOffice(tx, params.audit, "pastor.appointed", params.userId, {
    appointmentId: pending.id,
    invitationId: params.invitationId,
  });
  return "activated";
}

/** The Pastor's Clerk account was deleted: the appointment ends (kept as history). */
export async function endAppointmentsForDeletedUser(
  tx: Transaction,
  userId: string,
  at: Date,
  audit: AuditContext,
): Promise<void> {
  await lock(tx, LockKeys.pastorOffice);
  const active = await findActiveAppointment(tx);
  if (active?.userId === userId) {
    await endAppointment(
      tx,
      active.id,
      PastorAppointmentEndReason.IDENTITY_DELETED,
      at,
      audit,
    );
  }
}
