/**
 * The audit log end to end: real Express app and PostgreSQL (isolated
 * schema). Who is recorded, that a record and its action commit together,
 * that records cannot be changed, and that only SUPER_ADMIN can read them.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { AuditListResponse, MessageDetail } from "@repo/types";
import { InvitationPurpose } from "@repo/db";
import { AuthorizationError } from "../authorization/principal.js";
import { grantSuperAdmin } from "../cli/super-admin-grant.js";
import { revokeSuperAdmin } from "../cli/super-admin-revoke.js";
import { createClerkIdentitySync } from "../identity-sync/clerk-identity-sync.js";
import { parseClerkUserEvent } from "../identity-sync/clerk-user-events.js";
import { createLogger } from "../infrastructure/logger.js";
import { createInvitationService } from "../invitations/invitations.js";
import { createFakePrivilegedClerk } from "../test-support/fake-privileged-clerk.js";
import {
  deletedEvent,
  newSubject,
  newSvixId,
  userEvent,
} from "../test-support/webhook-fixtures.js";
import {
  createHarness,
  databaseSkip,
  type Harness,
} from "../test-support/harness.js";
import type { TestAccount } from "../test-support/privileged-accounts.js";
import { staffAudit } from "./audit.js";
import { createAuditLog } from "./audit-log.js";

const EVERY_PASTOR_PERMISSION = [
  "content.submit",
  "content.edit_own",
  "content.review",
  "content.publish",
  "contributors.view",
  "contributors.invite",
  "contributors.manage",
  "plans.manage",
  "announcements.manage",
  "comments.moderate",
  "analytics.view",
];

describe(
  "audit log (isolated PostgreSQL, HTTP)",
  { skip: databaseSkip },
  () => {
    let h: Harness;
    let owner: TestAccount;
    let pastor: TestAccount;

    before(async () => {
      h = await createHarness();
      owner = await h.superAdmin();
      pastor = await h.pastor(EVERY_PASTOR_PERMISSION);
    });
    after(async () => {
      await h.close();
    });

    const admin = <T = Record<string, unknown>>(
      who: TestAccount,
      method: string,
      path: string,
      body?: unknown,
    ) => h.request<T>(method, `/v1/admin${path}`, h.adminToken(who), body);

    const events = (where: object = {}) =>
      h.db.auditEvent.findMany({ where, orderBy: { id: "asc" } });
    const count = () => h.db.auditEvent.count();

    const sermon = async (author: TestAccount, title: string) => {
      const r = await admin<MessageDetail>(
        author,
        "POST",
        "/content/messages",
        {
          title,
          excerpt: "A short summary.",
          body: "Grace upon grace.",
          scripture: [
            { book: "ROM", chapter: 8, verseStart: null, verseEnd: null },
          ],
        },
      );
      assert.equal(r.status, 201, JSON.stringify(r.body));
      return r.body;
    };
    const act = async (
      who: TestAccount,
      message: MessageDetail,
      action: string,
      note?: string,
    ) => {
      const r = await admin<MessageDetail>(
        who,
        "POST",
        `/content/messages/${message.id}/actions/${action}`,
        { expectedVersion: message.version, ...(note ? { note } : {}) },
      );
      assert.equal(r.status, 200, JSON.stringify(r.body));
      return r.body;
    };

    it("records role, permission and status changes with actor and request id", async () => {
      const account = await h.account("Helper");
      const added = await admin(
        owner,
        "POST",
        `/users/${account.userId}/contributor`,
      );
      assert.equal(added.status, 200, JSON.stringify(added.body));

      const membership = await h.db.contributorMembership.findUniqueOrThrow({
        where: { currentUserId: account.userId },
      });
      const path = `/contributors/${membership.id}`;
      const set = await admin(owner, "PUT", `${path}/permissions`, {
        permissions: ["content.submit"],
      });
      assert.equal(set.status, 200, JSON.stringify(set.body));
      for (const status of ["SUSPENDED", "ACTIVE", "REMOVED"]) {
        const r = await admin(owner, "POST", `${path}/status`, { status });
        assert.equal(r.status, 200, JSON.stringify(r.body));
      }

      const recorded = await events({ targetId: account.userId });
      assert.deepEqual(
        recorded.map((e) => e.action),
        [
          "contributor.added",
          "permissions.changed",
          "contributor.suspended",
          "contributor.reactivated",
          "contributor.removed",
        ],
      );
      assert.ok(
        recorded.every(
          (e) => e.actorUserId === owner.userId && e.source === "ADMIN_APP",
        ),
      );
      assert.equal(recorded[0]?.requestId, added.headers.get("x-request-id"));
      assert.deepEqual(recorded[1]?.metadata, {
        role: "CONTRIBUTOR",
        granted: ["content.submit"],
        revoked: [],
      });
    });

    it("records sermon, plan, announcement and moderation actions, never their text", async () => {
      let message = await sermon(pastor, "Audited sermon");
      message = await act(pastor, message, "submit");
      message = await act(pastor, message, "requestChanges", "SECRET-NOTE");
      message = await act(pastor, message, "submit");
      message = await act(pastor, message, "approve");
      message = await act(pastor, message, "publish");
      assert.deepEqual(
        (await events({ targetId: message.id })).map((e) => e.action),
        [
          "sermon.submitted",
          "sermon.changes_requested",
          "sermon.submitted",
          "sermon.approved",
          "sermon.published",
        ],
      );

      const announcement = await admin<{ id: string; version: number }>(
        pastor,
        "POST",
        "/announcements",
        { title: "Harvest", body: "Join us." },
      );
      assert.equal(announcement.status, 201, JSON.stringify(announcement.body));
      const published = await admin(
        pastor,
        "POST",
        `/announcements/${announcement.body.id}/actions/publish`,
        { expectedVersion: announcement.body.version },
      );
      assert.equal(published.status, 200, JSON.stringify(published.body));

      const plan = await admin<{ id: string; version: number }>(
        pastor,
        "POST",
        "/plans",
        {
          title: "Week one",
          description: "Seven days.",
          days: [
            {
              title: "Day one",
              reflection: "",
              sermonId: null,
              references: [
                { book: "JHN", chapter: 1, verseStart: null, verseEnd: null },
              ],
            },
          ],
        },
      );
      assert.ok(plan.status < 300, JSON.stringify(plan.body));
      const live = await admin(
        pastor,
        "POST",
        `/plans/${plan.body.id}/actions/publish`,
        { expectedVersion: plan.body.version },
      );
      assert.equal(live.status, 200, JSON.stringify(live.body));

      const member = await h.member("Commenter");
      for (let i = 0; i < 2; i += 1) {
        const r = await admin(pastor, "POST", "/comments/restrictions", {
          userId: member.userId,
          reason: "SECRET-REASON",
        });
        assert.equal(r.status, 200, JSON.stringify(r.body));
      }
      assert.deepEqual(
        (await events({ targetId: member.userId })).map((e) => e.action),
        ["member.restricted"],
        "repeating a restriction changes nothing, so records nothing",
      );

      const all = await events();
      const actions = new Set(all.map((e) => e.action));
      assert.ok(actions.has("announcement.published"));
      assert.ok(actions.has("plan.published"));
      assert.doesNotMatch(
        JSON.stringify(all),
        /SECRET|Grace upon grace|Join us/,
      );
      // Including requests whose JSON body was parsed on the way.
      assert.ok(all.every((e) => e.source !== "ADMIN_APP" || e.requestId));
    });

    it("leaves no record for a refused or failed action", async () => {
      const before_ = await count();
      const message = await sermon(pastor, "Refused");
      const refused = await admin(
        pastor,
        "POST",
        `/content/messages/${message.id}/actions/publish`,
        { expectedVersion: message.version },
      );
      assert.equal(refused.status, 409);
      const stale = await admin(
        pastor,
        "POST",
        `/content/messages/${message.id}/actions/submit`,
        { expectedVersion: 99 },
      );
      assert.equal(stale.code, "VERSION_CONFLICT");
      const self = await admin(owner, "POST", `/users/${owner.userId}/status`, {
        status: "SUSPENDED",
      });
      assert.equal(self.status, 403);
      assert.equal(await count(), before_);
    });

    it("refuses the action when its record cannot be written", async () => {
      const account = await h.account("Unrecorded");
      const table = `"${h.schema}".audit_events`;
      await h.db.$executeRawUnsafe(
        `ALTER TABLE ${table} ADD CONSTRAINT test_refuse CHECK (action <> 'account.suspended') NOT VALID`,
      );
      try {
        const r = await admin(
          owner,
          "POST",
          `/users/${account.userId}/status`,
          {
            status: "SUSPENDED",
          },
        );
        assert.equal(r.status, 500);
        const user = await h.db.user.findUniqueOrThrow({
          where: { id: account.userId },
        });
        assert.equal(user.status, "ACTIVE", "the change rolled back");
      } finally {
        await h.db.$executeRawUnsafe(
          `ALTER TABLE ${table} DROP CONSTRAINT test_refuse`,
        );
      }
    });

    it("cannot be changed or deleted", async () => {
      const [first] = await events();
      assert.ok(first);
      const appendOnly = /append-only/;
      await assert.rejects(
        h.db.auditEvent.update({
          where: { id: first.id },
          data: { action: "x" },
        }),
        appendOnly,
      );
      await assert.rejects(
        h.db.auditEvent.delete({ where: { id: first.id } }),
        appendOnly,
      );
      await assert.rejects(
        h.db.$executeRawUnsafe(`TRUNCATE "${h.schema}".audit_events`),
        appendOnly,
      );
      for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
        const r = await admin(owner, method, "/audit-events", {});
        assert.equal(r.status, 404, method);
      }
    });

    it("is readable by SUPER_ADMIN only, by route and by service", async () => {
      const contributor = await h.contributor();
      for (const who of [pastor, contributor]) {
        const r = await admin(who, "GET", "/audit-events");
        assert.equal(r.status, 403);
      }
      const member = await h.member("Outsider");
      for (const token of [null, h.memberToken(member)]) {
        const r = await h.request("GET", "/v1/admin/audit-events", token);
        assert.equal(r.status, 401);
      }
      await assert.rejects(
        createAuditLog(h.db).list(
          {
            userId: pastor.userId,
            permissions: new Set(["users.manage"]),
          } as never,
          { page: 1, pageSize: 10 },
        ),
        AuthorizationError,
      );
      const ok = await admin<AuditListResponse>(owner, "GET", "/audit-events");
      assert.equal(ok.status, 200);
      assert.equal(ok.headers.get("cache-control"), "no-store");
    });

    it("lists newest first with filters, pages and names", async () => {
      const list = (query: string) =>
        admin<AuditListResponse>(owner, "GET", `/audit-events?${query}`);
      const all = await list("pageSize=2");
      assert.equal(all.body.items.length, 2);
      assert.equal(all.body.total, await count());
      const [newest, next] = all.body.items;
      assert.ok(newest && next && newest.occurredAt >= next.occurredAt);
      const second = await list("pageSize=2&page=2");
      assert.notEqual(second.body.items[0]?.id, newest.id);

      const filtered = await list(
        `action=sermon.published&actorId=${pastor.userId}`,
      );
      assert.equal(filtered.body.total, 1);
      assert.equal(filtered.body.items[0]?.target.label, "Audited sermon");
      assert.ok(filtered.body.items[0]?.actor?.name);
      assert.ok(filtered.body.actions.includes("contributor.added"));

      const today = new Date().toISOString().slice(0, 10);
      assert.ok((await list(`from=${today}&to=${today}`)).body.total > 0);
      assert.equal((await list("to=2000-01-01")).body.total, 0);
      for (const bad of [
        "from=yesterday",
        "actorId=1",
        "pageSize=500",
        "x=1",
      ]) {
        assert.equal((await list(bad)).status, 400, bad);
      }
    });

    it("records terminal grants and revocations without inventing an actor", async () => {
      const account = await h.account("Second owner");
      const run = { issuer: h.adminIssuer, subject: account.subject };
      const granted = await grantSuperAdmin(h.db, {
        ...run,
        mode: "additional",
        confirm: () => Promise.resolve(true),
      });
      assert.equal(granted.kind, "granted");
      const revoked = await revokeSuperAdmin(h.db, {
        ...run,
        confirm: () => Promise.resolve(true),
      });
      assert.equal(revoked.kind, "revoked");
      const recorded = await events({ targetId: account.userId });
      assert.deepEqual(
        recorded.map((e) => [e.action, e.source, e.actorUserId]),
        [
          ["super_admin.granted", "CLI", null],
          ["super_admin.revoked", "CLI", null],
        ],
      );
      assert.equal(
        (recorded[0]?.metadata as Record<string, unknown>)["command"],
        "admin:grant-super-admin",
      );
    });

    it("records invitations from creation to acceptance and revocation", async () => {
      const clerk = createFakePrivilegedClerk();
      const invitations = createInvitationService({
        db: h.db,
        clerk: clerk.api,
        adminAppOrigin: "http://localhost:3001",
        adminIssuer: h.adminIssuer,
        logger: createLogger({ NODE_ENV: "test", LOG_LEVEL: "silent" }),
      });
      const sent = await invitations.createInvitation({
        purpose: InvitationPurpose.CONTRIBUTOR,
        email: "invitee@example.com",
        name: { firstName: "Given", lastName: "Name" },
        audit: staffAudit(owner),
      });
      assert.equal(sent.status, "pending");
      await invitations.revokeInvitation(sent.invitationId, staffAudit(owner));
      const recorded = await events({ targetId: sent.invitationId });
      assert.deepEqual(
        recorded.map((e) => [e.action, e.actorUserId]),
        [
          ["invitation.created", owner.userId],
          ["invitation.revoked", owner.userId],
        ],
      );
      assert.doesNotMatch(JSON.stringify(recorded), /invitee@|http|inv_fake/);
    });

    it("records account bans and deletions from Clerk as system actions", async () => {
      const sync = createClerkIdentitySync(h.db);
      const subject = newSubject();
      const created = Date.now() - 10_000;
      const deliver = async (payload: Record<string, unknown>) => {
        const parsed = parseClerkUserEvent(payload);
        assert.equal(parsed.kind, "user-event");
        if (parsed.kind !== "user-event") return;
        await sync.process({
          domain: "privileged",
          issuer: h.adminIssuer,
          svixId: newSvixId(),
          event: parsed.event,
        });
      };
      const user = (banned: boolean, updatedAt: number) => ({
        id: subject,
        banned,
        createdAt: created,
        updatedAt,
      });
      await deliver(userEvent("user.created", user(false, created)));
      await deliver(userEvent("user.updated", user(true, created + 1)));
      await deliver(userEvent("user.updated", user(false, created + 2)));
      await deliver(deletedEvent(subject));
      const identity = await h.db.externalIdentity.findUniqueOrThrow({
        where: { issuer_subject: { issuer: h.adminIssuer, subject } },
      });
      const recorded = await events({ targetId: identity.userId });
      assert.deepEqual(
        recorded.map((e) => [e.action, e.source, e.actorUserId]),
        [
          "account.created",
          "account.banned",
          "account.unbanned",
          "account.deleted",
        ].map((action) => [action, "CLERK_WEBHOOK", null]),
      );
    });
  },
);
