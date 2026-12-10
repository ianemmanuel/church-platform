import {
  ExternalIdentityStatus,
  IdentityDomain as DbIdentityDomain,
  Prisma,
  WebhookEventOutcome,
  type DatabaseClient,
} from "@repo/db";
import type { IdentityDomain } from "../auth/identity.js";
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
  | { status: "processed"; outcome: WebhookEventOutcome }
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

async function applyEvent(
  tx: Transaction,
  delivery: ClerkWebhookDelivery,
  stored: StoredIdentity | null,
): Promise<WebhookEventOutcome> {
  const { event, issuer } = delivery;
  const key = { issuer_subject: { issuer, subject: event.subject } };

  // Tombstones are final: Clerk never reuses user IDs, so nothing after a
  // deletion (late create/update, repeated delete) changes the row.
  if (stored?.deletedAt != null) return WebhookEventOutcome.IGNORED_DELETED;

  if (event.type === "user.deleted") {
    const tombstone = {
      status: ExternalIdentityStatus.DELETED,
      deletedAt: event.occurredAt,
      // Keep the row for attribution and history; drop personal data.
      primaryEmail: null,
      firstName: null,
      lastName: null,
      lastEventAt:
        stored !== null && stored.lastEventAt > event.occurredAt
          ? stored.lastEventAt
          : event.occurredAt,
    };
    if (stored === null) {
      await tx.externalIdentity.create({
        data: {
          domain: toDbDomain(delivery.domain),
          issuer,
          subject: event.subject,
          ...tombstone,
        },
      });
    } else {
      await tx.externalIdentity.update({ where: key, data: tombstone });
    }
    return WebhookEventOutcome.APPLIED;
  }

  const { user } = event;
  if (
    stored !== null &&
    isStale(stored, user.providerUpdatedAt, event.occurredAt)
  ) {
    return WebhookEventOutcome.IGNORED_STALE;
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
  if (stored === null) {
    await tx.externalIdentity.create({
      data: {
        domain: toDbDomain(delivery.domain),
        issuer,
        subject: event.subject,
        ...snapshot,
      },
    });
  } else {
    await tx.externalIdentity.update({ where: key, data: snapshot });
  }
  return WebhookEventOutcome.APPLIED;
}

/**
 * Applies verified Clerk user events to `external_identities`.
 *
 * Each delivery is ONE transaction:
 *   1. per-identity advisory lock (serialises concurrent and duplicate
 *      deliveries for the same (issuer, subject));
 *   2. idempotency check on (domain, svix-id);
 *   3. ordering / tombstone checks and the identity write;
 *   4. the ledger row recording the event as processed.
 * Any failure rolls everything back, so an event is never marked processed
 * without its effect, and Clerk's retry will redo it.
 */
export function createClerkIdentitySync(db: DatabaseClient): ClerkIdentitySync {
  return {
    async process(delivery: ClerkWebhookDelivery): Promise<SyncResult> {
      const domain = toDbDomain(delivery.domain);
      const ledgerKey = {
        domain_svixId: { domain, svixId: delivery.svixId },
      };
      try {
        return await db.$transaction(async (tx) => {
          const lockKey = `${delivery.issuer}\n${delivery.event.subject}`;
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;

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
          const outcome = await applyEvent(tx, delivery, stored);

          await tx.clerkWebhookEvent.create({
            data: {
              domain,
              svixId: delivery.svixId,
              eventType: delivery.event.type,
              subject: delivery.event.subject,
              outcome,
              occurredAt: delivery.event.occurredAt,
            },
          });
          return { status: "processed", outcome } as const;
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
