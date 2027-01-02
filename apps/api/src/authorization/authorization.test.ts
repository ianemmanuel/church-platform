/**
 * Phase 3B authorization end to end: real Express app, real Clerk token
 * verification (locally minted keys), REAL PostgreSQL in an isolated schema,
 * fake privileged Clerk Backend API for invitations. No real Clerk.
 */
import { webhookAudit } from "../audit/audit.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Writable } from "node:stream";
import { after, before, beforeEach, describe, it } from "node:test";
import {
  ExternalIdentityStatus,
  InvitationPurpose,
  type DatabaseClient,
} from "@repo/db";
import type { MeResponse } from "@repo/types";
import { createApp } from "../app.js";
import { createClerkSessionVerifier } from "../auth/clerk-verifier.js";
import { createClerkIdentitySync } from "../identity-sync/clerk-identity-sync.js";
import { createLogger } from "../infrastructure/logger.js";
import {
  createInvitationService,
  type InvitationService,
} from "../invitations/invitations.js";
import { appointPastor } from "../pastor/pastor-appointments.js";
import { generousRateLimits } from "../test-support/app-fixtures.js";
import {
  createFakeClerkInstance,
  mintToken,
} from "../test-support/clerk-fixtures.js";
import {
  createFakePrivilegedClerk,
  type FakePrivilegedClerk,
} from "../test-support/fake-privileged-clerk.js";
import {
  createIsolatedDatabase,
  type IsolatedDatabase,
} from "../test-support/isolated-database.js";
import {
  createTestAccount,
  type TestAccount,
} from "../test-support/privileged-accounts.js";
import {
  createWebhookSecret,
  newSubject,
  postDelivery,
  signDelivery,
  userEvent,
} from "../test-support/webhook-fixtures.js";
import { createAdministrationService } from "./administration.js";
import { ALL_PERMISSIONS, permissionsInPool } from "./permissions.js";

const databaseUrl = process.env["DATABASE_URL"];
const skip =
  databaseUrl === undefined || databaseUrl === ""
    ? "DATABASE_URL not set"
    : false;

const ADMIN_ORIGIN = "http://localhost:3001";
const adminInstance = createFakeClerkInstance("admin");
const publicInstance = createFakeClerkInstance("public");
const ADMIN_ISSUER = adminInstance.issuer;
const adminSecret = createWebhookSecret();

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
let invitations: InvitationService;
let server: Server;
let base: string;

const tokenFor = (subject: string) =>
  mintToken(adminInstance, ADMIN_ORIGIN, { claims: { sub: subject } });

async function call(
  who: TestAccount | string | null,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (who !== null) {
    headers["Authorization"] =
      `Bearer ${tokenFor(typeof who === "string" ? who : who.subject)}`;
  }
  const response = await fetch(`${base}/v1/admin${path}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return {
    status: response.status,
    body: (await response.json()) as Record<string, unknown>,
  };
}

const errorCode = (r: { body: Record<string, unknown> }) =>
  (r.body["error"] as { code?: string } | undefined)?.code;

async function me(who: TestAccount | string): Promise<MeResponse> {
  const r = await call(who, "GET", "/me");
  assert.equal(r.status, 200);
  return r.body as unknown as MeResponse;
}

const account = (name = "Member") =>
  createTestAccount(db, { issuer: ADMIN_ISSUER, name });

async function superAdmin(): Promise<TestAccount> {
  const a = await account("Owner");
  await db.superAdminGrant.create({ data: { userId: a.userId } });
  return a;
}

/** An active Pastor holding `permissions` (assigned directly in the DB). */
async function pastor(permissions: string[] = []): Promise<TestAccount> {
  const a = await account("Pastor");
  const { appointmentId } = await appointPastor(db, {
    audit: webhookAudit,
    userId: a.userId,
    replaceActive: true,
  });
  await db.permissionAssignment.createMany({
    data: permissions.map((permission) => ({
      permission,
      pastorAppointmentId: appointmentId,
    })),
  });
  return a;
}

async function contributor(
  permissions: string[] = [],
): Promise<TestAccount & { membershipId: string }> {
  const a = await account("Contributor");
  const m = await db.contributorMembership.create({
    data: { userId: a.userId, currentUserId: a.userId },
  });
  await db.permissionAssignment.createMany({
    data: permissions.map((permission) => ({
      permission,
      contributorMembershipId: m.id,
    })),
  });
  return { ...a, membershipId: m.id };
}

/** Accept an invitation as Clerk + the verified admin webhook would. */
async function accept(invitationId: string, email: string): Promise<string> {
  const row = await db.invitation.findUniqueOrThrow({
    where: { id: invitationId },
  });
  clerk.accept(row.clerkInvitationId ?? "");
  const subject = newSubject();
  const delivery = signDelivery(
    adminSecret,
    userEvent("user.created", {
      id: subject,
      email,
      publicMetadata: { invitationRef: invitationId },
    }),
  );
  const response = await postDelivery(
    `${base}/v1/webhooks/clerk/admin`,
    delivery,
  );
  assert.equal(response.status, 200);
  return subject;
}

const NAME = { firstName: "Given", lastName: "Name" };
const PASTOR_FULL = [
  ...permissionsInPool("PASTOR"),
  ...permissionsInPool("CONTRIBUTOR"),
];

describe("Phase 3B authorization (isolated PostgreSQL, HTTP)", { skip }, () => {
  before(async () => {
    isolated = await createIsolatedDatabase(databaseUrl ?? "");
    db = isolated.db;
    const app = createApp({
      logger,
      db,
      corsAllowedOrigins: [],
      trustProxy: false,
      rateLimits: generousRateLimits,
      identitySync: createClerkIdentitySync(db),
      confirmInvitation: (id) =>
        invitations.confirmAcceptance(id, webhookAudit),
      administration: createAdministrationService({
        db,
        // Late-bound so each test's fake Clerk is used.
        invitations: {
          createInvitation: (p) => invitations.createInvitation(p),
          revokeInvitation: (id) =>
            invitations.revokeInvitation(id, webhookAudit),
          confirmAcceptance: (id) =>
            invitations.confirmAcceptance(id, webhookAudit),
          reconcile: () => invitations.reconcile(webhookAudit),
        },
      }),
      webhooks: {
        public: {
          issuer: publicInstance.issuer,
          signingSecret: createWebhookSecret(),
        },
        privileged: { issuer: ADMIN_ISSUER, signingSecret: adminSecret },
      },
      publicVerifier: createClerkSessionVerifier({
        domain: "public",
        issuer: publicInstance.issuer,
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
  });
  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await isolated.drop();
  });
  beforeEach(async () => {
    clerk = createFakePrivilegedClerk();
    invitations = createInvitationService({
      db,
      clerk: clerk.api,
      adminAppOrigin: ADMIN_ORIGIN,
      adminIssuer: ADMIN_ISSUER,
      logger,
      sendingGraceMs: 0,
    });
    await db.permissionAssignment.deleteMany();
    await db.contributorMembership.deleteMany();
    await db.pastorAppointment.deleteMany();
    await db.invitation.deleteMany();
    await db.superAdminGrant.deleteMany();
    logLines.length = 0;
  });

  describe("authentication comes first", () => {
    it("every administration route answers 401 without a valid privileged token", async () => {
      const routes: [string, string][] = [
        ["GET", "/me"],
        ["GET", "/me/profile"],
        ["PUT", `/users/${randomUUID()}/name`],
        ["GET", "/permissions"],
        ["GET", "/pastor"],
        ["POST", "/pastor/invitations"],
        ["POST", "/pastor/appointments"],
        ["POST", "/pastor/end"],
        ["PUT", "/pastor/permissions"],
        ["GET", "/users"],
        ["GET", "/contributors"],
        ["POST", "/contributors/invitations"],
      ];
      const publicToken = mintToken(publicInstance, ADMIN_ORIGIN);
      for (const [method, path] of routes) {
        assert.equal(
          (await call(null, method, path, method === "GET" ? undefined : {}))
            .status,
          401,
          `${method} ${path}`,
        );
        const withPublic = await fetch(`${base}/v1/admin${path}`, {
          method,
          headers: { Authorization: `Bearer ${publicToken}` },
        });
        assert.equal(withPublic.status, 401, `public token: ${method} ${path}`);
      }
    });

    it("a signed-in account not yet synchronised has no authority", async () => {
      const unknown = `user_${"x".repeat(20)}`;
      const body = await me(unknown);
      assert.deepEqual(body, {
        access: "SETTING_UP",
        userId: null,
        name: null,
        accountStatus: "NOT_SYNCED",
        roles: [],
        permissions: [],
        contributorStatus: null,
      });
      assert.equal((await call(unknown, "GET", "/pastor")).status, 403);
    });
  });

  describe("roles and effective permissions", () => {
    it("SUPER_ADMIN has every registered permission and no role elsewhere", async () => {
      const owner = await superAdmin();
      const body = await me(owner);
      assert.deepEqual(body.roles, ["SUPER_ADMIN"]);
      assert.deepEqual(body.permissions, [...ALL_PERMISSIONS].sort());
      const catalogue = await call(owner, "GET", "/permissions");
      assert.equal(
        (catalogue.body["permissions"] as unknown[]).length,
        ALL_PERMISSIONS.length,
      );
    });

    it("PASTOR has only the assigned permissions; CONTRIBUTOR only theirs", async () => {
      const p = await pastor(["contributors.view", "content.submit"]);
      assert.deepEqual(await me(p).then((b) => [b.roles, b.permissions]), [
        ["PASTOR"],
        ["content.submit", "contributors.view"],
      ]);
      const c = await contributor(["content.submit"]);
      assert.deepEqual(
        await me(c).then((b) => [b.roles, b.permissions, b.contributorStatus]),
        [["CONTRIBUTOR"], ["content.submit"], "ACTIVE"],
      );
      const none = await account();
      assert.deepEqual(await me(none).then((b) => [b.roles, b.permissions]), [
        [],
        [],
      ]);
    });

    it("PostgreSQL refuses assignments outside a grant's pool (CHECK matches the catalogue)", async () => {
      const p = await pastor();
      const c = await contributor();
      const appointment = await db.pastorAppointment.findFirstOrThrow({
        where: { userId: p.userId },
      });
      for (const key of [...ALL_PERMISSIONS, "made.up"]) {
        const pool = ALL_PERMISSIONS.includes(key as never) ? key : null;
        const contributorOk =
          pool !== null &&
          permissionsInPool("CONTRIBUTOR").includes(key as never);
        const pastorOk =
          contributorOk ||
          (pool !== null && permissionsInPool("PASTOR").includes(key as never));
        const tryInsert = (target: object) =>
          db.permissionAssignment
            .create({ data: { permission: key, ...target } })
            .then(
              () => true,
              () => false,
            );
        assert.equal(
          await tryInsert({ contributorMembershipId: c.membershipId }),
          contributorOk,
          `contributor ${key}`,
        );
        assert.equal(
          await tryInsert({ pastorAppointmentId: appointment.id }),
          pastorOk,
          `pastor ${key}`,
        );
      }
      await assert.rejects(
        db.permissionAssignment.create({
          data: {
            permission: "content.submit",
            contributorMembershipId: c.membershipId,
            pastorAppointmentId: appointment.id,
          },
        }),
        "one target only",
      );
    });

    it("suspended, banned and deleted accounts receive no protected permissions", async () => {
      const owner = await superAdmin();
      const p = await pastor(PASTOR_FULL);

      assert.equal(
        (
          await call(owner, "POST", `/users/${p.userId}/status`, {
            status: "SUSPENDED",
          })
        ).status,
        200,
      );
      let body = await me(p);
      assert.deepEqual(
        [body.accountStatus, body.roles, body.permissions],
        ["SUSPENDED", [], []],
      );
      assert.equal((await call(p, "GET", "/contributors")).status, 403);
      await call(owner, "POST", `/users/${p.userId}/status`, {
        status: "ACTIVE",
      });
      assert.equal(
        (await me(p)).permissions.length,
        PASTOR_FULL.length,
        "reactivated",
      );

      for (const status of [
        ExternalIdentityStatus.BANNED,
        ExternalIdentityStatus.DELETED,
      ]) {
        const c = await contributor(["content.submit"]);
        await db.externalIdentity.update({
          where: { id: c.identityId },
          data: { status },
        });
        body = await me(c);
        assert.equal(body.accountStatus, status);
        assert.deepEqual(body.permissions, []);
      }
    });

    it("revocation applies on the very next request (no cache)", async () => {
      const owner = await superAdmin();
      const c = await contributor(["content.submit", "content.edit_own"]);
      assert.equal((await me(c)).permissions.length, 2);
      const r = await call(
        owner,
        "PUT",
        `/contributors/${c.membershipId}/permissions`,
        { permissions: ["content.edit_own"] },
      );
      assert.equal(r.status, 200);
      assert.deepEqual((await me(c)).permissions, ["content.edit_own"]);
      await call(owner, "POST", `/contributors/${c.membershipId}/status`, {
        status: "SUSPENDED",
      });
      assert.deepEqual(
        await me(c).then((b) => [b.roles, b.permissions, b.contributorStatus]),
        [[], [], "SUSPENDED"],
      );
      await call(owner, "POST", `/contributors/${c.membershipId}/status`, {
        status: "REMOVED",
      });
      assert.deepEqual(
        await me(c).then((b) => [b.roles, b.contributorStatus]),
        [[], null],
      );
    });
  });

  describe("Pastor office: SUPER_ADMIN only", () => {
    it("Contributors and Pastors cannot appoint, replace or end a Pastor, or see the office", async () => {
      const p = await pastor(PASTOR_FULL);
      const c = await contributor(permissionsInPool("CONTRIBUTOR"));
      const target = await account();
      for (const who of [p, c]) {
        assert.equal((await call(who, "GET", "/pastor")).status, 403);
        assert.equal(
          (
            await call(who, "POST", "/pastor/appointments", {
              userId: target.userId,
              replaceActive: true,
            })
          ).status,
          403,
        );
        assert.equal(
          (
            await call(who, "POST", "/pastor/invitations", {
              ...NAME,
              email: "x@example.com",
              replaceActive: true,
            })
          ).status,
          403,
        );
        assert.equal((await call(who, "POST", "/pastor/end")).status, 403);
        assert.equal(
          (await call(who, "PUT", "/pastor/permissions", { permissions: [] }))
            .status,
          403,
        );
      }
      assert.equal(clerk.created.length, 0);
      const active = await db.pastorAppointment.findFirstOrThrow({
        where: { status: "ACTIVE" },
      });
      assert.equal(active.userId, p.userId, "unchanged");
    });

    it("SUPER_ADMIN appoints an existing account; replacement must be explicit; history is kept", async () => {
      const owner = await superAdmin();
      const first = await account("First");
      const second = await account("Second");
      assert.equal(
        (
          await call(owner, "POST", "/pastor/appointments", {
            userId: first.userId,
          })
        ).status,
        200,
      );
      const refused = await call(owner, "POST", "/pastor/appointments", {
        userId: second.userId,
      });
      assert.deepEqual(
        [refused.status, errorCode(refused)],
        [409, "ACTIVE_PASTOR_EXISTS"],
      );
      assert.equal(
        (
          await call(owner, "POST", "/pastor/appointments", {
            userId: second.userId,
            replaceActive: true,
          })
        ).status,
        200,
      );
      const overview = await call(owner, "GET", "/pastor");
      const active = overview.body["active"] as { user: { id: string } };
      assert.equal(active.user.id, second.userId);
      const history = overview.body["history"] as {
        endReason: string;
        user: { id: string };
      }[];
      assert.deepEqual(
        history.map((h) => [h.user.id, h.endReason]),
        [[first.userId, "REPLACED"]],
      );
      const self = await call(owner, "POST", "/pastor/appointments", {
        userId: owner.userId,
        replaceActive: true,
      });
      assert.equal(self.status, 403, "no self-appointment");
    });

    it("a former Pastor loses every pastoral permission even though old assignments remain", async () => {
      const owner = await superAdmin();
      const p = await pastor(PASTOR_FULL);
      assert.equal((await call(p, "GET", "/contributors")).status, 200);
      assert.equal((await call(owner, "POST", "/pastor/end")).status, 200);
      assert.deepEqual(await me(p).then((b) => [b.roles, b.permissions]), [
        [],
        [],
      ]);
      assert.equal((await call(p, "GET", "/contributors")).status, 403);
      assert.ok(
        (await db.permissionAssignment.count()) >= PASTOR_FULL.length,
        "rows still exist",
      );
      // Re-appointment is a new appointment: it starts with no permissions.
      await call(owner, "POST", "/pastor/appointments", { userId: p.userId });
      assert.deepEqual(await me(p).then((b) => [b.roles, b.permissions]), [
        ["PASTOR"],
        [],
      ]);
    });

    it("SUPER_ADMIN authority does not depend on any appointment", async () => {
      const owner = await superAdmin();
      await appointPastor(db, { audit: webhookAudit, userId: owner.userId });
      await call(owner, "POST", "/pastor/end");
      assert.deepEqual(
        (await me(owner)).permissions,
        [...ALL_PERMISSIONS].sort(),
      );
    });

    it("Pastor permissions: SUPER_ADMIN assigns within PASTOR+CONTRIBUTOR pools only, never to themselves", async () => {
      const owner = await superAdmin();
      const p = await pastor();
      const ok = await call(owner, "PUT", "/pastor/permissions", {
        permissions: [
          "content.publish",
          "content.submit",
          "contributors.invite",
        ],
      });
      assert.equal(ok.status, 200);
      assert.deepEqual((await me(p)).permissions, [
        "content.publish",
        "content.submit",
        "contributors.invite",
      ]);
      for (const bad of [
        "pastor.appoint",
        "users.manage",
        "permissions.manage",
      ]) {
        const r = await call(owner, "PUT", "/pastor/permissions", {
          permissions: [bad],
        });
        assert.deepEqual(
          [r.status, errorCode(r)],
          [400, "PERMISSION_OUTSIDE_POOL"],
          bad,
        );
      }
      const unknown = await call(owner, "PUT", "/pastor/permissions", {
        permissions: ["everything"],
      });
      assert.deepEqual(
        [unknown.status, errorCode(unknown)],
        [400, "UNKNOWN_PERMISSION"],
      );
      // SUPER_ADMIN who is also the Pastor cannot assign their own permissions.
      await call(owner, "POST", "/pastor/appointments", {
        userId: owner.userId,
        replaceActive: true,
      }).then((r) => assert.equal(r.status, 403));
      await appointPastor(db, {
        audit: webhookAudit,
        userId: owner.userId,
        replaceActive: true,
      });
      assert.equal(
        (await call(owner, "PUT", "/pastor/permissions", { permissions: [] }))
          .status,
        403,
      );
    });
  });

  describe("Contributors: the active Pastor, subject to permissions", () => {
    it("only a Pastor holding contributors.invite can invite, and only ever a Contributor", async () => {
      const without = await pastor(["contributors.view"]);
      assert.equal(
        (
          await call(without, "POST", "/contributors/invitations", {
            ...NAME,
            email: "a@example.com",
          })
        ).status,
        403,
      );
      await db.permissionAssignment.create({
        data: {
          permission: "contributors.invite",
          pastorAppointmentId: (
            await db.pastorAppointment.findFirstOrThrow({
              where: { status: "ACTIVE" },
            })
          ).id,
        },
      });
      const r = await call(without, "POST", "/contributors/invitations", {
        ...NAME,
        email: "a@example.com",
      });
      assert.deepEqual([r.status, r.body["status"]], [200, "pending"]);
      const row = await db.invitation.findUniqueOrThrow({
        where: { id: r.body["invitationId"] as string },
      });
      assert.equal(row.purpose, InvitationPurpose.CONTRIBUTOR);
      for (const injected of [
        { purpose: "PASTOR" },
        { role: "SUPER_ADMIN" },
        { permissions: ["content.publish"] },
      ]) {
        const bad = await call(without, "POST", "/contributors/invitations", {
          ...NAME,
          email: "b@example.com",
          ...injected,
        });
        assert.deepEqual(
          [bad.status, errorCode(bad)],
          [400, "INVALID_REQUEST"],
          JSON.stringify(injected),
        );
      }
      assert.equal(
        await db.invitation.count({
          where: { purpose: InvitationPurpose.PASTOR },
        }),
        0,
      );
    });

    it("a Contributor cannot invite or manage Contributors", async () => {
      const c = await contributor(permissionsInPool("CONTRIBUTOR"));
      const other = await contributor();
      assert.equal((await call(c, "GET", "/contributors")).status, 403);
      assert.equal(
        (
          await call(c, "POST", "/contributors/invitations", {
            ...NAME,
            email: "a@example.com",
          })
        ).status,
        403,
      );
      assert.equal(
        (
          await call(
            c,
            "PUT",
            `/contributors/${other.membershipId}/permissions`,
            { permissions: ["content.submit"] },
          )
        ).status,
        403,
      );
      assert.equal(
        (
          await call(c, "POST", `/contributors/${other.membershipId}/status`, {
            status: "REMOVED",
          })
        ).status,
        403,
      );
      assert.equal(
        (
          await call(c, "PUT", `/contributors/${c.membershipId}/permissions`, {
            permissions: ["content.submit"],
          })
        ).status,
        403,
      );
    });

    it("the Pastor assigns Contributor-pool permissions they hold; nothing outside the pool, nothing to themselves", async () => {
      const p = await pastor([
        "contributors.manage",
        "contributors.view",
        "content.submit",
        "content.edit_own",
      ]);
      const c = await contributor();
      const ok = await call(
        p,
        "PUT",
        `/contributors/${c.membershipId}/permissions`,
        { permissions: ["content.submit"] },
      );
      assert.equal(ok.status, 200);
      assert.deepEqual((await me(c)).permissions, ["content.submit"]);

      for (const bad of [
        "content.publish",
        "contributors.invite",
        "pastor.appoint",
        "permissions.manage",
      ]) {
        const r = await call(
          p,
          "PUT",
          `/contributors/${c.membershipId}/permissions`,
          { permissions: [bad] },
        );
        assert.deepEqual(
          [r.status, errorCode(r)],
          [400, "PERMISSION_OUTSIDE_POOL"],
          bad,
        );
      }
      await db.permissionAssignment.deleteMany({
        where: {
          permission: "content.edit_own",
          pastorAppointmentId: { not: null },
        },
      });
      const unheld = await call(
        p,
        "PUT",
        `/contributors/${c.membershipId}/permissions`,
        {
          permissions: ["content.submit", "content.edit_own"],
        },
      );
      assert.equal(
        unheld.status,
        403,
        "cannot grant a permission the Pastor does not hold",
      );

      // A Pastor who is also a Contributor cannot change their own membership.
      const own = await db.contributorMembership.create({
        data: { userId: p.userId, currentUserId: p.userId },
      });
      assert.equal(
        (
          await call(p, "PUT", `/contributors/${own.id}/permissions`, {
            permissions: ["content.submit"],
          })
        ).status,
        403,
      );
      assert.equal(
        (
          await call(p, "POST", `/contributors/${own.id}/status`, {
            status: "SUSPENDED",
          })
        ).status,
        403,
      );
    });

    it("the Pastor revokes Contributor invitations but never Pastor invitations", async () => {
      const owner = await superAdmin();
      const p = await pastor(["contributors.invite"]);
      const pastorInvite = await call(owner, "POST", "/pastor/invitations", {
        ...NAME,
        email: "next@example.com",
        replaceActive: true,
      });
      assert.equal(pastorInvite.body["status"], "pending");
      const contributorInvite = await call(
        p,
        "POST",
        "/contributors/invitations",
        { ...NAME, email: "c@example.com" },
      );
      assert.equal(
        (
          await call(
            p,
            "POST",
            `/invitations/${pastorInvite.body["invitationId"] as string}/revoke`,
          )
        ).status,
        403,
      );
      assert.equal(
        (
          await call(
            p,
            "POST",
            `/invitations/${contributorInvite.body["invitationId"] as string}/revoke`,
          )
        ).status,
        200,
      );
      const c = await contributor(permissionsInPool("CONTRIBUTOR"));
      assert.equal(
        (
          await call(
            c,
            "POST",
            `/invitations/${pastorInvite.body["invitationId"] as string}/revoke`,
          )
        ).status,
        403,
      );
      assert.equal(
        (
          await db.invitation.findUniqueOrThrow({
            where: { id: pastorInvite.body["invitationId"] as string },
          })
        ).status,
        "PENDING",
      );
    });
  });

  describe("privileged accounts: SUPER_ADMIN only, and never SUPER_ADMIN creation", () => {
    it("Pastors and Contributors cannot view or manage accounts; nobody can promote to SUPER_ADMIN over HTTP", async () => {
      const owner = await superAdmin();
      const p = await pastor(PASTOR_FULL);
      const target = await account();
      assert.equal((await call(p, "GET", "/users")).status, 403);
      assert.equal(
        (
          await call(p, "POST", `/users/${target.userId}/status`, {
            status: "SUSPENDED",
          })
        ).status,
        403,
      );
      assert.equal(
        (await call(p, "POST", `/users/${target.userId}/contributor`)).status,
        403,
      );
      for (const who of [owner, p]) {
        for (const [method, path, body] of [
          ["POST", `/users/${target.userId}/super-admin`, {}],
          ["POST", `/users/${target.userId}/roles`, { role: "SUPER_ADMIN" }],
          [
            "PUT",
            `/users/${target.userId}/permissions`,
            { permissions: ["pastor.appoint"] },
          ],
        ] as const) {
          assert.equal(
            (await call(who, method, path, body)).status,
            404,
            `${method} ${path}`,
          );
        }
        const injected = await call(
          who,
          "POST",
          `/users/${target.userId}/status`,
          { status: "ACTIVE", role: "SUPER_ADMIN" },
        );
        assert.equal(injected.status, who === owner ? 400 : 403);
      }
      assert.equal(await db.superAdminGrant.count(), 1);
    });

    it("SUPER_ADMIN manages accounts, but not their own or another SUPER_ADMIN's", async () => {
      const owner = await superAdmin();
      const other = await account();
      await db.superAdminGrant.create({ data: { userId: other.userId } });
      const r = await call(owner, "POST", `/users/${other.userId}/status`, {
        status: "SUSPENDED",
      });
      assert.deepEqual([r.status, errorCode(r)], [409, "PROTECTED_ACCOUNT"]);
      assert.equal(
        (
          await call(owner, "POST", `/users/${owner.userId}/status`, {
            status: "SUSPENDED",
          })
        ).status,
        403,
      );
      const listed = await call(owner, "GET", "/users");
      assert.equal((listed.body["users"] as unknown[]).length >= 2, true);

      const existing = await account();
      assert.equal(
        (await call(owner, "POST", `/users/${existing.userId}/contributor`))
          .status,
        200,
      );
      assert.deepEqual(
        await me(existing).then((b) => [b.roles, b.permissions]),
        [["CONTRIBUTOR"], []],
      );
      const again = await call(
        owner,
        "POST",
        `/users/${existing.userId}/contributor`,
      );
      assert.deepEqual(
        [again.status, errorCode(again)],
        [409, "ALREADY_CONTRIBUTOR"],
      );
    });
  });

  describe("invitation and appointment integration", () => {
    it("SUPER_ADMIN invites a Pastor → acceptance → Pastor (no permissions until assigned) → invites a Contributor → acceptance → Contributor", async () => {
      const owner = await superAdmin();
      const invite = await call(owner, "POST", "/pastor/invitations", {
        ...NAME,
        email: "pastor@example.com",
      });
      assert.deepEqual(
        [invite.status, invite.body["status"]],
        [200, "pending"],
      );
      assert.equal(
        clerk.created[0]?.redirectUrl,
        "http://localhost:3001/accept-invitation",
      );

      const pastorSubject = await accept(
        invite.body["invitationId"] as string,
        "pastor@example.com",
      );
      assert.deepEqual(
        await me(pastorSubject).then((b) => [b.roles, b.permissions]),
        [["PASTOR"], []],
      );
      assert.equal(
        (
          await call(pastorSubject, "POST", "/contributors/invitations", {
            ...NAME,
            email: "w@example.com",
          })
        ).status,
        403,
      );

      await call(owner, "PUT", "/pastor/permissions", {
        permissions: [
          "contributors.view",
          "contributors.invite",
          "contributors.manage",
          "content.submit",
        ],
      });
      const cInvite = await call(
        pastorSubject,
        "POST",
        "/contributors/invitations",
        { ...NAME, email: "writer@example.com" },
      );
      assert.equal(cInvite.body["status"], "pending");
      const listed = await call(pastorSubject, "GET", "/contributors");
      assert.equal((listed.body["pendingInvitations"] as unknown[]).length, 1);

      const writerSubject = await accept(
        cInvite.body["invitationId"] as string,
        "writer@example.com",
      );
      let writer = await me(writerSubject);
      assert.deepEqual(
        [writer.roles, writer.permissions, writer.contributorStatus],
        [["CONTRIBUTOR"], [], "ACTIVE"],
      );

      const membership = (await call(pastorSubject, "GET", "/contributors"))
        .body["contributors"] as { membershipId: string }[];
      assert.equal(membership.length, 1);
      await call(
        pastorSubject,
        "PUT",
        `/contributors/${membership[0]?.membershipId ?? ""}/permissions`,
        { permissions: ["content.submit"] },
      );
      writer = await me(writerSubject);
      assert.deepEqual(writer.permissions, ["content.submit"]);
      assert.equal(
        await db.superAdminGrant.count(),
        1,
        "acceptance never creates SUPER_ADMIN",
      );
    });

    it("a pending Pastor invitation confers no authority on the invitee", async () => {
      const owner = await superAdmin();
      const invite = await call(owner, "POST", "/pastor/invitations", {
        ...NAME,
        email: "pending@example.com",
      });
      const subject = newSubject();
      // The invitee's account syncs, but Clerk has not confirmed acceptance.
      await postDelivery(
        `${base}/v1/webhooks/clerk/admin`,
        signDelivery(
          adminSecret,
          userEvent("user.created", {
            id: subject,
            email: "pending@example.com",
            publicMetadata: { invitationRef: invite.body["invitationId"] },
          }),
        ),
      );
      assert.deepEqual(
        await me(subject).then((b) => [b.roles, b.permissions]),
        [[], []],
      );
      assert.equal((await call(subject, "GET", "/contributors")).status, 403);
    });

    it("direct appointment is refused while a Pastor invitation is pending", async () => {
      const owner = await superAdmin();
      await call(owner, "POST", "/pastor/invitations", {
        ...NAME,
        email: "pending@example.com",
      });
      const target = await account();
      const r = await call(owner, "POST", "/pastor/appointments", {
        userId: target.userId,
      });
      assert.deepEqual(
        [r.status, errorCode(r)],
        [409, "PENDING_APPOINTMENT_EXISTS"],
      );
    });
  });

  describe("official names and details", () => {
    const rename = (
      who: TestAccount | string,
      userId: string,
      firstName = "Official",
      lastName = "Name",
    ) => call(who, "PUT", `/users/${userId}/name`, { firstName, lastName });
    const userRow = (id: string) =>
      db.user.findUniqueOrThrow({ where: { id } });

    it("an invitation needs a valid first and last name, and sends none of it to Clerk", async () => {
      const owner = await superAdmin();
      for (const path of ["/pastor/invitations", "/contributors/invitations"]) {
        const missing = await call(owner, "POST", path, {
          email: "x@example.com",
        });
        assert.deepEqual(
          [missing.status, errorCode(missing)],
          [400, "INVALID_REQUEST"],
        );
        const blank = await call(owner, "POST", path, {
          email: "x@example.com",
          firstName: " ",
          lastName: "Doe",
        });
        assert.deepEqual(
          [blank.status, errorCode(blank)],
          [400, "INVALID_NAME"],
        );
      }
      assert.equal(await db.invitation.count(), 0);
      await call(owner, "POST", "/contributors/invitations", {
        email: "x@example.com",
        firstName: "Secretname",
        lastName: "Doe",
      });
      const listed = await call(owner, "GET", "/contributors");
      const pending = listed.body["pendingInvitations"] as { name: string }[];
      assert.deepEqual(
        pending.map((i) => i.name),
        ["Secretname Doe"],
      );
      assert.equal(clerk.created.length, 1);
      assert.ok(!JSON.stringify(clerk.created).includes("Secretname"));
      assert.ok(!logLines.join("").includes("Secretname"));
    });

    it("the invited name wins over the sign-in name, for both roles, and survives a Clerk update", async () => {
      const owner = await superAdmin();
      for (const path of ["/pastor/invitations", "/contributors/invitations"]) {
        const email = `${path.split("/")[1] ?? ""}@example.com`;
        const invite = await call(owner, "POST", path, {
          email,
          firstName: "Mary",
          lastName: "Wanjiku",
        });
        const subject = await accept(
          invite.body["invitationId"] as string,
          email,
        );
        assert.equal((await me(subject)).name, "Mary Wanjiku", path);
        await postDelivery(
          `${base}/v1/webhooks/clerk/admin`,
          signDelivery(
            adminSecret,
            userEvent("user.updated", {
              id: subject,
              email,
              firstName: "Nickname",
              updatedAt: Date.now() + 60_000,
            }),
          ),
        );
        const identity = await db.externalIdentity.findFirstOrThrow({
          where: { subject },
          include: { user: true },
        });
        assert.equal(identity.user.firstName, "Nickname", "sync still works");
        assert.equal((await me(subject)).name, "Mary Wanjiku", path);
      }
    });

    it("SUPER_ADMIN names the Pastor and Contributors; the Pastor names Contributors; each is audited without the name", async () => {
      const owner = await superAdmin();
      const p = await pastor(["contributors.view", "contributors.manage"]);
      const c = await contributor();
      assert.equal(
        (await rename(owner, p.userId, "Peter", "Otieno")).status,
        200,
      );
      assert.equal((await me(p)).name, "Peter Otieno");
      assert.equal((await rename(p, c.userId, "Ann", "Mwangi")).status, 200);
      assert.equal((await me(c)).name, "Ann Mwangi");
      assert.equal((await rename(p, c.userId, "Ann", "Mwangi")).status, 200);
      const events = await db.auditEvent.findMany({
        where: {
          action: "account.name_changed",
          targetId: { in: [p.userId, c.userId] },
        },
        orderBy: { occurredAt: "asc" },
      });
      assert.deepEqual(
        events.map((e) => [e.actorUserId, e.targetId, e.metadata]),
        [
          [owner.userId, p.userId, {}],
          [p.userId, c.userId, {}],
        ],
        "an unchanged name is not a change",
      );
      const bad = await rename(p, c.userId, "<b>", "X");
      assert.deepEqual([bad.status, errorCode(bad)], [400, "INVALID_NAME"]);
    });

    it("refuses oneself, callers without the permission, administrators and unrelated accounts", async () => {
      const owner = await superAdmin();
      const p = await pastor(["contributors.view", "contributors.manage"]);
      const c = await contributor(permissionsInPool("CONTRIBUTOR"));
      const other = await contributor();
      assert.equal((await rename(c, other.userId)).status, 403);
      assert.equal((await rename(c, c.userId)).status, 403);
      assert.equal((await rename(p, p.userId)).status, 403);
      assert.equal((await rename(owner, owner.userId)).status, 403);

      // A Pastor who also writes is still the administrator's to name.
      const both = await contributor();
      await appointPastor(db, {
        audit: webhookAudit,
        userId: both.userId,
        replaceActive: true,
      });
      const manager = await superAdmin();
      assert.equal(
        (await rename(p, other.userId)).status,
        403,
        "a former Pastor",
      );
      assert.equal((await rename(manager, both.userId)).status, 200);

      // Administrators keep their sign-in name, whatever else they are.
      await db.superAdminGrant.create({ data: { userId: other.userId } });
      const admin = await rename(owner, other.userId);
      assert.deepEqual(
        [admin.status, errorCode(admin)],
        [409, "NAME_FROM_SIGN_IN"],
      );

      const nobody = await account();
      assert.equal((await rename(owner, nobody.userId)).status, 404);
      const member = await createTestAccount(db, {
        issuer: publicInstance.issuer,
        domain: "PUBLIC",
      });
      assert.equal((await rename(owner, member.userId)).status, 404);
      assert.equal((await userRow(member.userId)).officialFirstName, null);
      await assert.rejects(
        db.user.update({
          where: { id: member.userId },
          data: { officialFirstName: "A", officialLastName: "B" },
        }),
        "PostgreSQL refuses it too",
      );
    });

    it("Contributor details: visible with contributors.view only; what may be edited follows the caller", async () => {
      const owner = await superAdmin();
      const p = await pastor(["contributors.view"]);
      const c = await contributor(["content.submit"]);
      const path = `/contributors/${c.membershipId}`;
      assert.equal((await call(c, "GET", path)).status, 403);
      const seen = await call(p, "GET", path);
      assert.equal(seen.status, 200);
      const profile = seen.body["profile"] as Record<string, unknown>;
      assert.deepEqual(
        [
          profile["id"],
          profile["name"],
          profile["signInName"],
          profile["officialName"],
          profile["email"],
          profile["publishedSermons"],
          profile["canEditName"],
          seen.body["permissions"],
          seen.body["isSelf"],
        ],
        [
          c.userId,
          "Contributor Account",
          "Contributor Account",
          null,
          c.email,
          0,
          false,
          ["content.submit"],
          false,
        ],
      );
      const byOwner = await call(owner, "GET", path);
      assert.equal(
        (byOwner.body["profile"] as Record<string, unknown>)["canEditName"],
        true,
      );
      assert.equal(
        (await call(owner, "GET", `/contributors/${c.userId}`)).status,
        404,
      );
    });

    it("everyone sees their own details, and only their own", async () => {
      const p = await pastor();
      const c = await contributor();
      const own = async (who: TestAccount) =>
        (await call(who, "GET", "/me/profile")).body as unknown as {
          profile: { id: string; email: string; canEditName: boolean };
          pastorSince: string | null;
          contributorSince: string | null;
        };
      const pastorView = await own(p);
      assert.deepEqual(
        [pastorView.profile.id, pastorView.profile.canEditName],
        [p.userId, false],
      );
      assert.ok(pastorView.pastorSince !== null);
      assert.equal(pastorView.contributorSince, null);
      const contributorView = await own(c);
      assert.deepEqual(
        [contributorView.profile.id, contributorView.profile.email],
        [c.userId, c.email],
      );
      assert.ok(contributorView.contributorSince !== null);
      const unknown = await call(newSubject(), "GET", "/me/profile");
      assert.deepEqual(unknown.body, {
        profile: null,
        pastorSince: null,
        contributorSince: null,
      });
    });
  });

  it("denials are logged without tokens", async () => {
    const c = await contributor();
    const token = tokenFor(c.subject);
    await fetch(`${base}/v1/admin/pastor`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const logs = logLines.join("");
    assert.ok(logs.includes("Permission denied"));
    assert.ok(!logs.includes(token.split(".")[2] ?? token));
  });
});
