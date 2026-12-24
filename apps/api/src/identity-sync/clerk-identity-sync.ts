import { recordAudit, webhookAudit } from "../audit/audit.js";
import {
  ExternalIdentityStatus,
  IdentityDomain as DbIdentityDomain,
  Prisma,
  UserStatus,
  WebhookEventOutcome,
  type DatabaseClient,
} from "@repo/db";
import type { IdentityDomain } from "../auth/identity.js";
import { lock, LockKeys } from "../infrastructure/advisory-locks.js";
import { purgeMemberData } from "../members/purge.js";
import { claimInvitation } from "../invitations/invitations.js";
import { endAppointmentsForDeletedUser } from "../pastor/pastor-appointments.js";
import type { ClerkUserEvent } from "./clerk-user-events.js";

export interface ClerkWebhookDelivery {
  /** Fixed by the webhook ROUTE, never by the payload. */
  domain: IdentityDomain;
  /** Issuer of that route's Clerk application (server configuration). */
  issuer: string;
  /** `svix-id` header: the idempotency key (covered by the signature). */
  svixId: string;
  event: ClerkUserEvent;
}

export type SyncResult =
  | {
      status: "processed";
      outcome: WebhookEventOutcome;
      /** An invitation this identity claimed; acceptance still needs confirming. */
      claimedInvitationId?: string;
    }
  | { status: "duplicate" };

export interface ClerkIdentitySync {
  process(delivery: ClerkWebhookDelivery): Promise<SyncResult>;
}

type Transaction = Prisma.TransactionClient;
type StoredIdentity = NonNullable<
  Awaited<ReturnType<Transaction["externalIdentity"]["findUnique"]>>
>;

const toDbDomain = (domain: IdentityDomain) =>
  domain === "public" ? DbIdentityDomain.PUBLIC : DbIdentityDomain.ADMIN;

/**
 * True when the incoming snapshot is not newer than what is stored.
 * Ordered by Clerk's user `updated_at`, then by the event timestamp (covers
 * changes that do not bump `updated_at`). Equal on both: already applied.
 */
function isStale(
  stored: StoredIdentity,
  providerUpdatedAt: Date,
  occurredAt: Date,
): boolean {
  const storedUpdated = stored.providerUpdatedAt?.getTime() ?? 0;
  const incomingUpdated = providerUpdatedAt.getTime();
  if (incomingUpdated !== storedUpdated) return incomingUpdated < storedUpdated;
  return occurredAt.getTime() <= stored.lastEventAt.getTime();
}

interface Applied {
  outcome: WebhookEventOutcome;
  /** Identity row id after an applied create/update (for invitation claims). */
  identityId?: string;
}

/** Account status changes are security events; profile edits are not. */
async function auditAccount(
  tx: Transaction,
  action:
    | "account.created"
    | "account.banned"
    | "account.unbanned"
    | "account.deleted",
  userId: string,
  domain: DbIdentityDomain,
): Promise<void> {
  await recordAudit(tx, webhookAudit, {
    action,
    targetType: "user",
    targetId: userId,
    metadata: { domain },
  });
}

async function applyEvent(
  tx: Transaction,
  delivery: ClerkWebhookDelivery,
  stored: StoredIdentity | null,
): Promise<Applied> {
  const { event, issuer } = delivery;
  const domain = toDbDomain(delivery.domain);
  const key = { issuer_subject: { issuer, subject: event.subject } };

  // Tombstones are final: Clerk never reuses user IDs, so nothing after a
  // deletion (late create/update, repeated delete) changes the row.
  if (stored?.deletedAt != null)
    return { outcome: WebhookEventOutcome.IGNORED_DELETED };

  if (event.type === "user.deleted") {
    const tombstone = {
      status: ExternalIdentityStatus.DELETED,
      deletedAt: event.occurredAt,
      // The identity drops personal data. The internal USER keeps its names
      // so historical content stays attributed; it is deactivated instead.
      primaryEmail: null,
      firstName: null,
      lastName: null,
      lastEventAt:
        stored !== null && stored.lastEventAt > event.occurredAt
          ? stored.lastEventAt
          : event.occurredAt,
    };
    if (stored === null) {
      const user = await tx.user.create({
        data: {
          domain,
          status: UserStatus.DEACTIVATED,
          deactivatedAt: event.occurredAt,
        },
      });
      await tx.externalIdentity.create({
        data: {
          domain,
          issuer,
          subject: event.subject,
          userId: user.id,
          ...tombstone,
        },
      });
      await auditAccount(tx, "account.deleted", user.id, domain);
    } else {
      await tx.externalIdentity.update({ where: key, data: tombstone });
      // Before the row is touched, in the order member writes use.
      if (domain === DbIdentityDomain.PUBLIC) {
        await lock(tx, LockKeys.member(stored.userId));
      }
      await tx.user.updateMany({
        // Suspended accounts are deactivated too; deactivation is final.
        where: {
          id: stored.userId,
          status: { not: UserStatus.DEACTIVATED },
        },
        data: {
          status: UserStatus.DEACTIVATED,
          deactivatedAt: event.occurredAt,
        },
      });
      if (domain === DbIdentityDomain.PUBLIC) {
        await purgeMemberData(tx, stored.userId);
      }
      if (domain === DbIdentityDomain.ADMIN) {
        await endAppointmentsForDeletedUser(
          tx,
          stored.userId,
          event.occurredAt,
          webhookAudit,
        );
      }
      await auditAccount(tx, "account.deleted", stored.userId, domain);
    }
    return { outcome: WebhookEventOutcome.APPLIED };
  }

  const { user } = event;
  if (
    stored !== null &&
    isStale(stored, user.providerUpdatedAt, event.occurredAt)
  ) {
    return { outcome: WebhookEventOutcome.IGNORED_STALE };
  }
  const snapshot = {
    primaryEmail: user.primaryEmail,
    firstName: user.firstName,
    lastName: user.lastName,
    banned: user.banned,
    status: user.banned
      ? ExternalIdentityStatus.BANNED
      : ExternalIdentityStatus.ACTIVE,
    providerCreatedAt: user.providerCreatedAt,
    providerUpdatedAt: user.providerUpdatedAt,
    lastEventAt: event.occurredAt,
  };
  // Clerk-owned profile fields; displayName is application-owned and untouched.
  const profile = { firstName: user.firstName, lastName: user.lastName };
  if (stored === null) {
    // A new identity always gets its own new internal user: never linked
    // to an existing user (not by email, not across domains).
    const created = await tx.user.create({ data: { domain, ...profile } });
    const identity = await tx.externalIdentity.create({
      data: {
        domain,
        issuer,
        subject: event.subject,
        userId: created.id,
        ...snapshot,
      },
    });
    // Public sign-ups are ordinary use; a new privileged account is not.
    if (domain === DbIdentityDomain.ADMIN) {
      await auditAccount(tx, "account.created", created.id, domain);
    }
    if (user.banned) {
      await auditAccount(tx, "account.banned", created.id, domain);
    }
    return { outcome: WebhookEventOutcome.APPLIED, identityId: identity.id };
  }
  await tx.externalIdentity.update({ where: key, data: snapshot });
  await tx.user.update({ where: { id: stored.userId }, data: profile });
  if (stored.banned !== user.banned) {
    const action = user.banned ? "account.banned" : "account.unbanned";
    await auditAccount(tx, action, stored.userId, domain);
  }
  return { outcome: WebhookEventOutcome.APPLIED, identityId: stored.id };
}

/**
 * Applies verified Clerk user events to `users` + `external_identities`.
 *
 * Each delivery is ONE transaction:
 *   1. per-identity advisory lock (serialises concurrent and duplicate
 *      deliveries for the same (issuer, subject));
 *   2. idempotency check on (domain, svix-id);
 *   3. ordering / tombstone checks and the identity + user write;
 *   4. on the ADMIN route only: an invitation claim if the verified profile
 *      carries an invitation reference (grants nothing by itself);
 *   5. the ledger row recording the event as processed.
 * Any failure rolls everything back, so an event is never marked processed
 * without its effect, and Clerk's retry will redo it.
 */
export function createClerkIdentitySync(db: DatabaseClient): ClerkIdentitySync {
  return {
    async process(delivery: ClerkWebhookDelivery): Promise<SyncResult> {
      const domain = toDbDomain(delivery.domain);
      const ledgerKey = { domain_svixId: { domain, svixId: delivery.svixId } };
      try {
        return await db.$transaction(async (tx) => {
          await lock(
            tx,
            LockKeys.identity(delivery.issuer, delivery.event.subject),
          );

          const seen = await tx.clerkWebhookEvent.findUnique({
            where: ledgerKey,
            select: { id: true },
          });
          if (seen !== null) return { status: "duplicate" } as const;

          const stored = await tx.externalIdentity.findUnique({
            where: {
              issuer_subject: {
                issuer: delivery.issuer,
                subject: delivery.event.subject,
              },
            },
          });
          const applied = await applyEvent(tx, delivery, stored);

          let claimedInvitationId: string | undefined;
          const { event } = delivery;
          if (
            domain === DbIdentityDomain.ADMIN &&
            event.type !== "user.deleted" &&
            event.user.invitationRef !== undefined &&
            applied.identityId !== undefined
          ) {
            const claim = await claimInvitation(tx, {
              invitationRef: event.user.invitationRef,
              identityId: applied.identityId,
              at: event.occurredAt,
              audit: webhookAudit,
            });
            if (claim.kind === "claimed")
              claimedInvitationId = claim.invitationId;
          }

          await tx.clerkWebhookEvent.create({
            data: {
              domain,
              svixId: delivery.svixId,
              eventType: event.type,
              subject: event.subject,
              outcome: applied.outcome,
              occurredAt: event.occurredAt,
            },
          });
          return {
            status: "processed",
            outcome: applied.outcome,
            ...(claimedInvitationId === undefined
              ? {}
              : { claimedInvitationId }),
          } as const;
        });
      } catch (error) {
        // Safety net: if the ledger insert lost a race, the event IS processed.
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === "P2002" &&
          (await db.clerkWebhookEvent.findUnique({
            where: ledgerKey,
            select: { id: true },
          })) !== null
        ) {
          return { status: "duplicate" };
        }
        throw error;
      }
    },
  };
}
