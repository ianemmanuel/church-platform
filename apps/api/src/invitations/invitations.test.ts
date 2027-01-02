/**
 * Invitations, correlation and internal identities, end to end:
 * signed webhook deliveries → real Express app → Clerk's real verifyWebhook →
 * REAL PostgreSQL (isolated throwaway schema with all migrations).
 * Clerk's Backend API is an in-memory fake (no real Clerk is contacted).
 */
import { webhookAudit } from "../audit/audit.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Writable } from "node:stream";
import { after, before, beforeEach, describe, it } from "node:test";
import { InvitationPurpose, type DatabaseClient } from "@repo/db";
import { createApp } from "../app.js";
import { createClerkSessionVerifier } from "../auth/clerk-verifier.js";
import { createClerkIdentitySync } from "../identity-sync/clerk-identity-sync.js";
import { createLogger } from "../infrastructure/logger.js";
import {
  appointPastor,
  findActiveAppointment,
} from "../pastor/pastor-appointments.js";
import { generousRateLimits } from "../test-support/app-fixtures.js";
import {
  createFakeClerkInstance,
  mintToken,
} from "../test-support/clerk-fixtures.js";
import {
  clerkApiError,
  createFakePrivilegedClerk,
  type FakePrivilegedClerk,
} from "../test-support/fake-privileged-clerk.js";
import {
  createIsolatedDatabase,
  type IsolatedDatabase,
} from "../test-support/isolated-database.js";
import {
  createWebhookSecret,
  deletedEvent,
  newSubject,
  postDelivery,
  signDelivery,
  userEvent,
} from "../test-support/webhook-fixtures.js";
import {
  createInvitationService,
  InvitationError,
  type InvitationService,
} from "./invitations.js";

const databaseUrl = process.env["DATABASE_URL"];
const skip =
  databaseUrl === undefined || databaseUrl === ""
    ? "DATABASE_URL not set"
    : false;

const ADMIN_ORIGIN = "http://localhost:3001";
const adminInstance = createFakeClerkInstance("admin");
const publicInstance = createFakeClerkInstance("public");
const ADMIN_ISSUER = adminInstance.issuer;
const PUBLIC_ISSUER = publicInstance.issuer;
const adminSecret = createWebhookSecret();
const publicSecret = createWebhookSecret();

const logLines: string[] = [];
const logger = createLogger(
  { NODE_ENV: "test", LOG_LEVEL: "debug" },
  new Writable({
    write(chunk: Buffer, _e, cb) {
      logLines.push(chunk.toString("utf8"));
      cb();
    },
  }),
);

let isolated: IsolatedDatabase;
let db: DatabaseClient;
let clerk: FakePrivilegedClerk;
let service: InvitationService;
let server: Server;
let base: string;

function newService(fake: FakePrivilegedClerk): InvitationService {
  return createInvitationService({
    db,
    clerk: fake.api,
    adminAppOrigin: ADMIN_ORIGIN,
    adminIssuer: ADMIN_ISSUER,
    logger,
    sendingGraceMs: 0,
  });
}

async function startApp(): Promise<void> {
  const app = createApp({
    logger,
    db,
    corsAllowedOrigins: [],
    trustProxy: false,
    rateLimits: generousRateLimits,
    identitySync: createClerkIdentitySync(db),
    // Late-bound so each test's service (and fake Clerk) is used.
    confirmInvitation: (id) => service.confirmAcceptance(id, webhookAudit),
    webhooks: {
      public: { issuer: PUBLIC_ISSUER, signingSecret: publicSecret },
      privileged: { issuer: ADMIN_ISSUER, signingSecret: adminSecret },
    },
    publicVerifier: createClerkSessionVerifier({
      domain: "public",
      issuer: PUBLIC_ISSUER,
      jwtKey: publicInstance.jwtKey,
      authorizedParties: ["http://localhost:3000"],
    }),
    privilegedVerifier: createClerkSessionVerifier({
      domain: "privileged",
      issuer: ADMIN_ISSUER,
      jwtKey: adminInstance.jwtKey,
      authorizedParties: [ADMIN_ORIGIN],
    }),
  });
  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", () => {
      base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      resolve();
    });
  });
}

/** A signed user.created/updated from the ADMIN (or public) Clerk application. */
async function deliverUser(options: {
  subject: string;
  email: string;
  ref?: string;
  route?: "admin" | "public";
  type?: "user.created" | "user.updated";
  firstName?: string;
  updatedAt?: number;
  svixId?: string;
}): Promise<{ status: number; body: Record<string, unknown> }> {
  const route = options.route ?? "admin";
  const payload = userEvent(
    options.type ?? "user.created",
    {
      id: options.subject,
      email: options.email,
      ...(options.firstName === undefined
        ? {}
        : { firstName: options.firstName }),
      ...(options.updatedAt === undefined
        ? {}
        : {
            updatedAt: options.updatedAt,
            createdAt: options.updatedAt - 1000,
          }),
      publicMetadata:
        options.ref === undefined ? {} : { invitationRef: options.ref },
    },
    options.updatedAt,
  );
  const delivery = signDelivery(
    route === "admin" ? adminSecret : publicSecret,
    payload,
    options.svixId === undefined ? {} : { svixId: options.svixId },
  );
  const response = await postDelivery(
    `${base}/v1/webhooks/clerk/${route}`,
    delivery,
  );
  return {
    status: response.status,
    body: (await response.json()) as Record<string, unknown>,
  };
}

const invitation = (id: string) =>
  db.invitation.findUniqueOrThrow({ where: { id } });
const appointmentFor = (invitationId: string) =>
  db.pastorAppointment.findUniqueOrThrow({ where: { invitationId } });
const identity = (issuer: string, subject: string) =>
  db.externalIdentity.findUniqueOrThrow({
    where: { issuer_subject: { issuer, subject } },
    include: { user: true },
  });

const NAME = { firstName: "Given", lastName: "Name" };

async function invitePastor(
  email = "pastor@example.com",
  replaceActivePastor = false,
) {
  const result = await service.createInvitation({
    audit: webhookAudit,
    name: NAME,
    purpose: InvitationPurpose.PASTOR,
    email,
    replaceActivePastor,
  });
  assert.equal(result.status, "pending");
  return result.invitationId;
}

/** Full happy path: Clerk accepts, then the verified user.created arrives. */
async function acceptAsNewAccount(invitationId: string, email: string) {
  const row = await invitation(invitationId);
  clerk.accept(row.clerkInvitationId ?? "");
  const subject = newSubject();
  const response = await deliverUser({ subject, email, ref: invitationId });
  assert.equal(response.status, 200);
  return subject;
}

const rejectsWith = (promise: Promise<unknown>, code: string) =>
  assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof InvitationError, String(error));
    assert.equal(error.code, code);
    return true;
  });

describe(
  "Phase 3A identity, invitations and Pastor office (isolated PostgreSQL)",
  { skip },
  () => {
    before(async () => {
      isolated = await createIsolatedDatabase(databaseUrl ?? "");
      db = isolated.db;
      await startApp();
    });
    after(async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await isolated.drop();
    });
    beforeEach(async () => {
      clerk = createFakePrivilegedClerk();
      service = newService(clerk);
      await db.permissionAssignment.deleteMany();
      await db.contributorMembership.deleteMany();
      await db.pastorAppointment.deleteMany();
      await db.invitation.deleteMany();
      logLines.length = 0;
    });

    describe("internal identities", () => {
      it("each external identity gets its own internal user; profile syncs, display name stays app-owned", async () => {
        const subject = newSubject();
        const t0 = Date.now() - 60_000;
        await deliverUser({
          subject,
          email: "member@example.com",
          route: "public",
          firstName: "Ruth",
          updatedAt: t0,
        });
        const row = await identity(PUBLIC_ISSUER, subject);
        assert.equal(row.user.domain, "PUBLIC");
        assert.equal(row.user.firstName, "Ruth");
        await db.user.update({
          where: { id: row.userId },
          data: { displayName: "Sister Ruth" },
        });

        await deliverUser({
          subject,
          email: "member@example.com",
          route: "public",
          type: "user.updated",
          firstName: "Naomi",
          updatedAt: t0 + 5000,
        });
        const updated = await identity(PUBLIC_ISSUER, subject);
        assert.equal(updated.userId, row.userId, "same internal user");
        assert.equal(updated.user.firstName, "Naomi");
        assert.equal(
          updated.user.displayName,
          "Sister Ruth",
          "never overwritten from Clerk",
        );
      });

      it("the same email in both Clerk applications yields two unlinked users", async () => {
        const email = "same.person@example.com";
        const pub = newSubject();
        const adm = newSubject();
        await deliverUser({ subject: pub, email, route: "public" });
        await deliverUser({ subject: adm, email, route: "admin" });
        const a = await identity(PUBLIC_ISSUER, pub);
        const b = await identity(ADMIN_ISSUER, adm);
        assert.notEqual(a.userId, b.userId);
        assert.deepEqual([a.user.domain, b.user.domain], ["PUBLIC", "ADMIN"]);
      });

      it("deleting the Clerk account deactivates the user but keeps names for attribution, and ends a Pastor's appointment", async () => {
        const subject = newSubject();
        await deliverUser({
          subject,
          email: "former@example.com",
          firstName: "Former",
        });
        const { userId } = await identity(ADMIN_ISSUER, subject);
        await appointPastor(db, { audit: webhookAudit, userId });

        const response = await postDelivery(
          `${base}/v1/webhooks/clerk/admin`,
          signDelivery(adminSecret, deletedEvent(subject)),
        );
        assert.equal(response.status, 200);
        const row = await identity(ADMIN_ISSUER, subject);
        assert.equal(row.primaryEmail, null, "identity drops personal data");
        assert.equal(row.user.status, "DEACTIVATED");
        assert.equal(row.user.firstName, "Former", "attribution kept");
        const history = await db.pastorAppointment.findFirstOrThrow({
          where: { userId },
        });
        assert.deepEqual(
          [history.status, history.endReason],
          ["ENDED", "IDENTITY_DELETED"],
        );
        assert.equal(await findActiveAppointment(db), null);
      });
    });

    describe("creating invitations", () => {
      it("records first, then invites through the privileged Clerk app with only an opaque reference", async () => {
        const id = await invitePastor("  Pastor@Example.com ");
        const row = await invitation(id);
        assert.equal(row.status, "PENDING");
        assert.equal(row.email, "pastor@example.com");
        assert.ok(row.clerkInvitationId?.startsWith("inv_fake_"));
        assert.ok(row.expiresAt !== null && row.expiresAt > new Date());
        assert.deepEqual(clerk.created, [
          {
            email: "pastor@example.com",
            redirectUrl: "http://localhost:3001/accept-invitation",
            invitationRef: id,
            expiresInDays: 7,
          },
        ]);
        const appointment = await appointmentFor(id);
        assert.equal(appointment.status, "PENDING");
        assert.equal(appointment.userId, null);
        assert.equal(
          await findActiveAppointment(db),
          null,
          "a pending invitation is not a Pastor",
        );
      });

      it("allows one outstanding Pastor invitation at a time, even concurrently", async () => {
        const results = await Promise.allSettled(
          [
            "a@example.com",
            "b@example.com",
            "c@example.com",
            "d@example.com",
          ].map((email) =>
            service.createInvitation({
              audit: webhookAudit,
              name: NAME,
              purpose: InvitationPurpose.PASTOR,
              email,
            }),
          ),
        );
        assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
        for (const r of results.filter((x) => x.status === "rejected")) {
          assert.ok(r.reason instanceof InvitationError);
        }
        assert.equal(
          await db.invitation.count({ where: { status: "PENDING" } }),
          1,
        );
        assert.equal(
          await db.pastorAppointment.count({ where: { status: "PENDING" } }),
          1,
        );
        assert.equal(clerk.created.length, 1, "losers never reach Clerk");
      });

      it("refuses a Pastor invitation while a Pastor is active, unless it explicitly replaces them", async () => {
        const subject = newSubject();
        await deliverUser({ subject, email: "current@example.com" });
        await appointPastor(db, {
          audit: webhookAudit,
          userId: (await identity(ADMIN_ISSUER, subject)).userId,
        });
        await rejectsWith(
          service.createInvitation({
            audit: webhookAudit,
            name: NAME,
            purpose: InvitationPurpose.PASTOR,
            email: "next@example.com",
          }),
          "ACTIVE_PASTOR_EXISTS",
        );
        const id = await invitePastor("next@example.com", true);
        assert.equal(
          (await findActiveAppointment(db))?.status,
          "ACTIVE",
          "current Pastor stays until acceptance",
        );
        assert.ok((await appointmentFor(id)).replacesAppointmentId !== null);
      });

      it("supports many Contributors but one outstanding invitation per address", async () => {
        for (const email of ["one@example.com", "two@example.com"]) {
          const r = await service.createInvitation({
            audit: webhookAudit,
            name: NAME,
            purpose: InvitationPurpose.CONTRIBUTOR,
            email,
          });
          assert.equal(r.status, "pending");
        }
        await rejectsWith(
          service.createInvitation({
            audit: webhookAudit,
            name: NAME,
            purpose: InvitationPurpose.CONTRIBUTOR,
            email: "ONE@example.com",
          }),
          "OUTSTANDING_INVITATION_EXISTS",
        );
        assert.equal(
          await db.pastorAppointment.count(),
          0,
          "contributors never touch the Pastor office",
        );
      });

      it("rejects invalid input and missing Clerk configuration before writing anything", async () => {
        await rejectsWith(
          service.createInvitation({
            audit: webhookAudit,
            name: NAME,
            purpose: InvitationPurpose.CONTRIBUTOR,
            email: "nope",
          }),
          "INVALID_EMAIL",
        );
        const unconfigured = createInvitationService({
          db,
          clerk: undefined,
          adminAppOrigin: ADMIN_ORIGIN,
          adminIssuer: ADMIN_ISSUER,
          logger,
        });
        await rejectsWith(
          unconfigured.createInvitation({
            audit: webhookAudit,
            name: NAME,
            purpose: InvitationPurpose.CONTRIBUTOR,
            email: "x@example.com",
          }),
          "CLERK_NOT_CONFIGURED",
        );
        assert.equal(await db.invitation.count(), 0);
      });

      it("existing privileged account: nothing sent, invitation FAILED, office freed", async () => {
        clerk.userEmails.add("existing@example.com");
        const result = await service.createInvitation({
          audit: webhookAudit,
          name: NAME,
          purpose: InvitationPurpose.PASTOR,
          email: "existing@example.com",
        });
        assert.equal(result.status, "account-exists");
        assert.equal(clerk.created.length, 0);
        const row = await invitation(result.invitationId);
        assert.deepEqual(
          [row.status, row.failureReason, row.outstandingKey],
          ["FAILED", "ACCOUNT_EXISTS", null],
        );
        assert.equal(
          (await appointmentFor(result.invitationId)).status,
          "CANCELLED",
        );
        await invitePastor("someone.else@example.com"); // office free again
      });

      it("Clerk refusal (4xx) fails the invitation; Clerk outage before sending fails it too", async () => {
        clerk.failures.create = clerkApiError(422, "form_identifier_exists");
        const refused = await service.createInvitation({
          audit: webhookAudit,
          name: NAME,
          purpose: InvitationPurpose.PASTOR,
          email: "p@example.com",
        });
        assert.equal(refused.status, "rejected");
        assert.equal(
          (await invitation(refused.invitationId)).failureReason,
          "CLERK_REJECTED",
        );
        assert.equal(
          (await appointmentFor(refused.invitationId)).endReason,
          "INVITATION_FAILED",
        );

        clerk.failures.countUsers = new TypeError("fetch failed");
        const down = await service.createInvitation({
          audit: webhookAudit,
          name: NAME,
          purpose: InvitationPurpose.CONTRIBUTOR,
          email: "c@example.com",
        });
        assert.equal(down.status, "clerk-unavailable");
        assert.equal(
          (await invitation(down.invitationId)).failureReason,
          "CLERK_UNAVAILABLE",
        );
      });

      it("unknown outcome (timeout): stays SENDING; reconciliation fails it if Clerk never created it", async () => {
        clerk.failures.create = new TypeError("fetch failed");
        const r = await service.createInvitation({
          audit: webhookAudit,
          name: NAME,
          purpose: InvitationPurpose.PASTOR,
          email: "p@example.com",
        });
        assert.equal(r.status, "unconfirmed");
        assert.equal((await invitation(r.invitationId)).status, "SENDING");
        assert.equal(
          (await appointmentFor(r.invitationId)).status,
          "PENDING",
          "office reserved while uncertain",
        );

        clerk.failures.create = undefined;
        const summary = await service.reconcile(webhookAudit);
        assert.equal(summary.failed, 1);
        const row = await invitation(r.invitationId);
        assert.deepEqual(
          [row.status, row.failureReason],
          ["FAILED", "NOT_CREATED_AT_CLERK"],
        );
        assert.equal(
          (await appointmentFor(r.invitationId)).status,
          "CANCELLED",
        );
      });

      it("created at Clerk but the response was lost: reconciliation adopts it by reference", async () => {
        clerk.setFailAfterCreate(new TypeError("socket hang up"));
        const r = await service.createInvitation({
          audit: webhookAudit,
          name: NAME,
          purpose: InvitationPurpose.CONTRIBUTOR,
          email: "c@example.com",
        });
        assert.equal(r.status, "unconfirmed");
        clerk.setFailAfterCreate(undefined);
        const summary = await service.reconcile(webhookAudit);
        assert.equal(summary.adopted, 1);
        const row = await invitation(r.invitationId);
        assert.equal(row.status, "PENDING");
        assert.equal(row.clerkInvitationId, clerk.byRef(r.invitationId)?.id);
      });
    });

    describe("acceptance and correlation", () => {
      it("verified acceptance activates the Pastor appointment for that exact account", async () => {
        const id = await invitePastor();
        const subject = await acceptAsNewAccount(id, "pastor@example.com");
        const { userId } = await identity(ADMIN_ISSUER, subject);
        const row = await invitation(id);
        assert.deepEqual(
          [row.status, row.acceptedUserId, row.outstandingKey],
          ["ACCEPTED", userId, null],
        );
        const active = await findActiveAppointment(db);
        assert.equal(active?.userId, userId);
        assert.equal(active?.invitationId, id);
      });

      it("out of order: the account event before Clerk reports acceptance; reconciliation completes it", async () => {
        const id = await invitePastor();
        const subject = newSubject();
        await deliverUser({ subject, email: "pastor@example.com", ref: id });
        let row = await invitation(id);
        assert.equal(
          row.status,
          "PENDING",
          "claim recorded, nothing granted yet",
        );
        assert.ok(row.claimedIdentityId !== null);
        assert.equal(await findActiveAppointment(db), null);

        clerk.accept(row.clerkInvitationId ?? "");
        const summary = await service.reconcile(webhookAudit);
        assert.equal(summary.accepted, 1);
        row = await invitation(id);
        assert.equal(row.status, "ACCEPTED");
        assert.equal(
          (await findActiveAppointment(db))?.userId,
          (await identity(ADMIN_ISSUER, subject)).userId,
        );
      });

      it("duplicate and repeated deliveries never re-apply or create a second appointment", async () => {
        const id = await invitePastor();
        const row = await invitation(id);
        clerk.accept(row.clerkInvitationId ?? "");
        const subject = newSubject();
        const svixId = `msg_${randomUUID()}`;
        const first = await deliverUser({
          subject,
          email: "pastor@example.com",
          ref: id,
          svixId,
        });
        const again = await deliverUser({
          subject,
          email: "pastor@example.com",
          ref: id,
          svixId,
        });
        assert.deepEqual(first.body, {
          status: "processed",
          outcome: "APPLIED",
        });
        assert.deepEqual(again.body, { status: "duplicate" });
        // A later update carrying the same reference is harmless too.
        await deliverUser({
          subject,
          email: "pastor@example.com",
          ref: id,
          type: "user.updated",
          updatedAt: Date.now() + 1000,
        });
        assert.equal(
          await db.pastorAppointment.count({ where: { status: "ACTIVE" } }),
          1,
        );
        assert.equal((await invitation(id)).status, "ACCEPTED");
      });

      it("explicit replacement: accepting ends the previous Pastor and activates the new one", async () => {
        const oldSubject = newSubject();
        await deliverUser({ subject: oldSubject, email: "old@example.com" });
        const { appointmentId: oldAppointment } = await appointPastor(db, {
          audit: webhookAudit,
          userId: (await identity(ADMIN_ISSUER, oldSubject)).userId,
        });
        const id = await invitePastor("new@example.com", true);
        await acceptAsNewAccount(id, "new@example.com");
        const previous = await db.pastorAppointment.findUniqueOrThrow({
          where: { id: oldAppointment },
        });
        assert.deepEqual(
          [previous.status, previous.endReason],
          ["ENDED", "REPLACED"],
        );
        assert.equal((await findActiveAppointment(db))?.invitationId, id);
      });

      it("a different Pastor appointed meanwhile is never displaced: the invitation's appointment is cancelled", async () => {
        const id = await invitePastor("invitee@example.com");
        const otherSubject = newSubject();
        await deliverUser({
          subject: otherSubject,
          email: "other@example.com",
        });
        const otherUser = (await identity(ADMIN_ISSUER, otherSubject)).userId;
        await appointPastor(db, { audit: webhookAudit, userId: otherUser });

        await acceptAsNewAccount(id, "invitee@example.com");
        assert.equal(
          (await invitation(id)).status,
          "ACCEPTED",
          "the account itself is accepted",
        );
        const appointment = await appointmentFor(id);
        assert.deepEqual(
          [appointment.status, appointment.endReason],
          ["CANCELLED", "CONFLICTING_ACTIVE_PASTOR"],
        );
        assert.equal((await findActiveAppointment(db))?.userId, otherUser);
      });

      it("contributor acceptance links the account and touches no appointment", async () => {
        const r = await service.createInvitation({
          audit: webhookAudit,
          name: NAME,
          purpose: InvitationPurpose.CONTRIBUTOR,
          email: "writer@example.com",
        });
        const subject = await acceptAsNewAccount(
          r.invitationId,
          "writer@example.com",
        );
        const row = await invitation(r.invitationId);
        assert.equal(row.status, "ACCEPTED");
        assert.equal(
          row.acceptedUserId,
          (await identity(ADMIN_ISSUER, subject)).userId,
        );
        const membership = await db.contributorMembership.findUniqueOrThrow({
          where: { invitationId: r.invitationId },
        });
        assert.deepEqual(
          [membership.status, membership.userId],
          ["ACTIVE", row.acceptedUserId],
        );
        assert.equal(
          await db.permissionAssignment.count(),
          0,
          "acceptance grants the role, never permissions",
        );
        assert.equal(await db.pastorAppointment.count(), 0);
      });
    });

    describe("correlation never grants on untrusted or inconsistent evidence", () => {
      it("the public application's events cannot claim an invitation", async () => {
        const id = await invitePastor();
        clerk.accept((await invitation(id)).clerkInvitationId ?? "");
        await deliverUser({
          subject: newSubject(),
          email: "pastor@example.com",
          ref: id,
          route: "public",
        });
        const row = await invitation(id);
        assert.equal(row.claimedIdentityId, null);
        assert.equal(row.status, "PENDING");
        assert.equal(await findActiveAppointment(db), null);
      });

      it("a reference alone is not enough: Clerk must report THIS invitation accepted", async () => {
        const id = await invitePastor();
        await deliverUser({
          subject: newSubject(),
          email: "pastor@example.com",
          ref: id,
        });
        assert.equal(await findActiveAppointment(db), null);
        assert.equal((await service.reconcile(webhookAudit)).accepted, 0);
        assert.equal((await invitation(id)).status, "PENDING");
      });

      it("an account whose verified email differs from the invited address fails the invitation", async () => {
        const id = await invitePastor("pastor@example.com");
        clerk.accept((await invitation(id)).clerkInvitationId ?? "");
        await deliverUser({
          subject: newSubject(),
          email: "someone.else@example.com",
          ref: id,
        });
        const row = await invitation(id);
        assert.deepEqual(
          [row.status, row.failureReason],
          ["FAILED", "CORRELATION_MISMATCH"],
        );
        assert.equal((await appointmentFor(id)).status, "CANCELLED");
        assert.equal(await findActiveAppointment(db), null);
      });

      it("two different accounts claiming one invitation: fail closed for both", async () => {
        const id = await invitePastor();
        await deliverUser({
          subject: newSubject(),
          email: "pastor@example.com",
          ref: id,
        });
        await deliverUser({
          subject: newSubject(),
          email: "pastor@example.com",
          ref: id,
        });
        clerk.accept((await invitation(id)).clerkInvitationId ?? "");
        await service.reconcile(webhookAudit);
        const row = await invitation(id);
        assert.deepEqual(
          [row.status, row.failureReason],
          ["FAILED", "CORRELATION_MISMATCH"],
        );
        assert.equal(await findActiveAppointment(db), null);
      });

      it("unknown references are ignored; the account is still synchronised", async () => {
        const subject = newSubject();
        const response = await deliverUser({
          subject,
          email: "x@example.com",
          ref: randomUUID(),
        });
        assert.equal(response.status, 200);
        assert.equal(
          (await identity(ADMIN_ISSUER, subject)).user.domain,
          "ADMIN",
        );
      });

      it("revoked: local first, so a later acceptance is never honoured; Clerk revoked too", async () => {
        const id = await invitePastor();
        const clerkId = (await invitation(id)).clerkInvitationId ?? "";
        assert.deepEqual(await service.revokeInvitation(id, webhookAudit), {
          clerk: "revoked",
        });
        assert.equal(clerk.invitations.get(clerkId)?.status, "revoked");
        const row = await invitation(id);
        assert.deepEqual([row.status, row.outstandingKey], ["REVOKED", null]);
        assert.equal(
          (await appointmentFor(id)).endReason,
          "INVITATION_REVOKED",
        );

        clerk.setStatus(clerkId, "accepted"); // even if Clerk somehow accepted it
        await deliverUser({
          subject: newSubject(),
          email: "pastor@example.com",
          ref: id,
        });
        assert.equal((await invitation(id)).status, "REVOKED");
        assert.equal(await findActiveAppointment(db), null);
        await rejectsWith(
          service.revokeInvitation(id, webhookAudit),
          "NOT_REVOCABLE",
        );
      });

      it("revocation at Clerk failing is retried by reconciliation", async () => {
        const id = await invitePastor();
        const clerkId = (await invitation(id)).clerkInvitationId ?? "";
        clerk.failures.revoke = new TypeError("fetch failed");
        assert.deepEqual(await service.revokeInvitation(id, webhookAudit), {
          clerk: "retry-pending",
        });
        assert.equal(clerk.invitations.get(clerkId)?.status, "pending");
        clerk.failures.revoke = undefined;
        assert.equal(
          (await service.reconcile(webhookAudit)).clerkRevokesRetried,
          1,
        );
        assert.equal(clerk.invitations.get(clerkId)?.status, "revoked");
      });

      it("expired at Clerk: reconciliation expires it and frees the office", async () => {
        const id = await invitePastor();
        clerk.setStatus(
          (await invitation(id)).clerkInvitationId ?? "",
          "expired",
        );
        assert.equal((await service.reconcile(webhookAudit)).expired, 1);
        assert.equal((await invitation(id)).status, "EXPIRED");
        assert.equal(
          (await appointmentFor(id)).endReason,
          "INVITATION_EXPIRED",
        );
        await invitePastor("second.try@example.com");
      });
    });

    describe("boundaries", () => {
      it("logs contain no invitation links, tickets or invited email addresses", async () => {
        const id = await invitePastor("very.private.pastor@example.com");
        await acceptAsNewAccount(id, "very.private.pastor@example.com");
        const logs = logLines.join("");
        assert.ok(logs.includes(id), "operations are logged by invitation id");
        for (const forbidden of [
          "very.private.pastor@example.com",
          "accept-invitation",
          "__clerk_ticket",
        ]) {
          assert.ok(!logs.includes(forbidden), `log contains ${forbidden}`);
        }
      });

      it("invitation and appointment routes need authentication AND permission (Phase 3B)", async () => {
        // A verified privileged account with no role (no SUPER_ADMIN grant,
        // appointment or membership) can reach none of them.
        const noRole = () => ({
          Authorization: `Bearer ${mintToken(adminInstance, ADMIN_ORIGIN)}`,
          "Content-Type": "application/json",
        });
        const routes: [string, string, number][] = [
          ["GET", "/v1/admin/pastor", 403],
          ["POST", "/v1/admin/pastor/invitations", 403],
          ["POST", "/v1/admin/pastor/appointments", 403],
          ["POST", "/v1/admin/pastor/end", 403],
          ["GET", "/v1/admin/contributors", 403],
          ["POST", "/v1/admin/contributors/invitations", 403],
          ["POST", `/v1/admin/invitations/${randomUUID()}/revoke`, 403],
          // Deliberate negative: there is NO generic invitation endpoint that
          // takes a purpose. Invitations exist only as purpose-specific routes
          // above, each behind its own permission, so this stays a 404.
          ["POST", "/v1/admin/invitations", 404],
        ];
        for (const [method, path, expected] of routes) {
          const body =
            method === "GET"
              ? undefined
              : JSON.stringify({ email: "x@example.com" });
          const anonymous = await fetch(`${base}${path}`, {
            method,
            ...(body === undefined ? {} : { body }),
          });
          assert.equal(anonymous.status, 401, `anonymous ${method} ${path}`);
          const authed = await fetch(`${base}${path}`, {
            method,
            headers: noRole(),
            ...(body === undefined ? {} : { body }),
          });
          assert.equal(authed.status, expected, `${method} ${path}`);
        }
        // The public domain has no invitation routes at all.
        const publicRoute = await fetch(`${base}/v1/public/invitations`, {
          method: "POST",
        });
        assert.equal(publicRoute.status, 401);
        assert.equal(await db.invitation.count(), 0);
        assert.equal(clerk.created.length, 0);
      });
    });
  },
);
