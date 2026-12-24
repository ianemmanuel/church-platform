import { randomUUID } from "node:crypto";
/**
 * Phase 4 content platform end to end: real Express app, real Clerk token
 * verification (locally minted keys), REAL PostgreSQL in an isolated schema,
 * in-memory fake object storage (no Supabase project involved).
 */
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Writable } from "node:stream";
import { after, before, beforeEach, describe, it } from "node:test";
import { MediaUploadStatus, type DatabaseClient } from "@repo/db";
import type {
  MessageDetail,
  PublicMessage,
  PublicMessageListResponse,
  UploadIntentResponse,
} from "@repo/types";
import { createApp } from "../app.js";
import type { Principal } from "../authorization/principal.js";
import { createClerkSessionVerifier } from "../auth/clerk-verifier.js";
import { createClerkIdentitySync } from "../identity-sync/clerk-identity-sync.js";
import { createLogger } from "../infrastructure/logger.js";
import { runMediaCleanup } from "../media/cleanup.js";
import { createMediaService } from "../media/media-service.js";
import { appointPastor } from "../pastor/pastor-appointments.js";
import { generousRateLimits } from "../test-support/app-fixtures.js";
import {
  createFakeClerkInstance,
  mintToken,
} from "../test-support/clerk-fixtures.js";
import {
  createFakeStorage,
  IMAGES,
  type FakeStorage,
} from "../test-support/fake-storage.js";
import {
  createIsolatedDatabase,
  type IsolatedDatabase,
} from "../test-support/isolated-database.js";
import {
  createTestAccount,
  type TestAccount,
} from "../test-support/privileged-accounts.js";
import { createWebhookSecret } from "../test-support/webhook-fixtures.js";
import { createEngagementService } from "../engagement/engagement.js";
import { createContentService } from "./messages.js";

const databaseUrl = process.env["DATABASE_URL"];
const skip =
  databaseUrl === undefined || databaseUrl === ""
    ? "DATABASE_URL not set"
    : false;

const ADMIN_ORIGIN = "http://localhost:3001";
const adminInstance = createFakeClerkInstance("admin");
const publicInstance = createFakeClerkInstance("public");

const logger = createLogger(
  { NODE_ENV: "test", LOG_LEVEL: "silent" },
  new Writable({ write: (_c, _e, cb) => cb() }),
);

let isolated: IsolatedDatabase;
let db: DatabaseClient;
let storage: FakeStorage;
let server: Server;
let base: string;

type Reply<T = Record<string, unknown>> = { status: number; body: T };

const token = (subject: string) =>
  mintToken(adminInstance, ADMIN_ORIGIN, { claims: { sub: subject } });

async function call<T = Record<string, unknown>>(
  who: TestAccount | null,
  method: string,
  path: string,
  body?: unknown,
): Promise<Reply<T>> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (who !== null) headers["Authorization"] = `Bearer ${token(who.subject)}`;
  const response = await fetch(`${base}/v1/admin/content${path}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, body: (await response.json()) as T };
}

async function pub<T = Record<string, unknown>>(
  path: string,
): Promise<Reply<T>> {
  const response = await fetch(`${base}/v1/content${path}`);
  return { status: response.status, body: (await response.json()) as T };
}

const code = (r: { body: unknown }) =>
  (r.body as { error?: { code?: string } }).error?.code;

const account = (name: string) =>
  createTestAccount(db, { issuer: adminInstance.issuer, name });

async function contributor(
  name: string,
  permissions = ["content.submit", "content.edit_own"],
): Promise<TestAccount> {
  const a = await account(name);
  const m = await db.contributorMembership.create({
    data: { userId: a.userId, currentUserId: a.userId },
  });
  await db.permissionAssignment.createMany({
    data: permissions.map((permission) => ({
      permission,
      contributorMembershipId: m.id,
    })),
  });
  return a;
}

async function pastor(
  permissions = [
    "content.review",
    "content.publish",
    "content.submit",
    "content.edit_own",
  ],
): Promise<TestAccount> {
  const a = await account("Pastor");
  const { appointmentId } = await appointPastor(db, {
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

const complete = (title: string, extra: Record<string, unknown> = {}) => ({
  title,
  excerpt: "A short summary.",
  body: "Grace upon grace.\n\nSecond paragraph.",
  ...extra,
});

async function draft(
  who: TestAccount,
  title = "Walking in Grace",
  extra: Record<string, unknown> = {},
): Promise<MessageDetail> {
  const r = await call<MessageDetail>(
    who,
    "POST",
    "/messages",
    complete(title, extra),
  );
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
}

async function act(
  who: TestAccount,
  message: Pick<MessageDetail, "id" | "version">,
  action: string,
  note?: string,
): Promise<Reply<MessageDetail>> {
  return call<MessageDetail>(
    who,
    "POST",
    `/messages/${message.id}/actions/${action}`,
    {
      expectedVersion: message.version,
      ...(note === undefined ? {} : { note }),
    },
  );
}

/** Drives a message to PUBLISHED. */
async function publish(
  author: TestAccount,
  reviewer: TestAccount,
  message: MessageDetail,
): Promise<MessageDetail> {
  let m = message;
  for (const [who, action] of [
    [author, "submit"],
    [reviewer, "approve"],
    [reviewer, "publish"],
  ] as const) {
    const r = await act(who, m, action);
    assert.equal(r.status, 200, `${action}: ${JSON.stringify(r.body)}`);
    m = r.body;
  }
  return m;
}

async function upload(
  who: TestAccount,
  bytes: Uint8Array = IMAGES.png(),
  contentType = "image/png",
  fileName = "cover.png",
): Promise<UploadIntentResponse> {
  const intent = await call<UploadIntentResponse>(who, "POST", "/uploads", {
    contentType,
    fileName,
    size: bytes.length,
  });
  assert.equal(intent.status, 201, JSON.stringify(intent.body));
  storage.putObject(intent.body.bucket, intent.body.path, bytes, contentType);
  return intent.body;
}

describe(
  "Phase 4 content platform (isolated PostgreSQL, HTTP)",
  { skip },
  () => {
    before(async () => {
      isolated = await createIsolatedDatabase(databaseUrl ?? "");
      db = isolated.db;
      storage = createFakeStorage();
      const media = createMediaService({
        db,
        storage,
        logger,
        readTtlSeconds: 3600,
      });
      const app = createApp({
        logger,
        db,
        corsAllowedOrigins: [],
        trustProxy: false,
        rateLimits: generousRateLimits,
        identitySync: createClerkIdentitySync(db),
        media,
        content: createContentService({ db, media }),
        webhooks: {
          public: {
            issuer: publicInstance.issuer,
            signingSecret: createWebhookSecret(),
          },
          privileged: {
            issuer: adminInstance.issuer,
            signingSecret: createWebhookSecret(),
          },
        },
        publicVerifier: createClerkSessionVerifier({
          domain: "public",
          issuer: publicInstance.issuer,
          jwtKey: publicInstance.jwtKey,
          authorizedParties: ["http://localhost:3000"],
        }),
        privilegedVerifier: createClerkSessionVerifier({
          domain: "privileged",
          issuer: adminInstance.issuer,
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
      // Revisions are immutable (a trigger refuses row DELETE), and messages
      // and revisions reference each other; TRUNCATE ... CASCADE fires no row
      // triggers and clears the whole content graph (never users or roles).
      await db.$executeRawUnsafe(
        `TRUNCATE "${isolated.schema}".message_revisions, "${isolated.schema}".messages, "${isolated.schema}".media_uploads, "${isolated.schema}".topics CASCADE`,
      );
      await db.permissionAssignment.deleteMany();
      await db.contributorMembership.deleteMany();
      await db.pastorAppointment.deleteMany();
      storage.objects.clear();
      storage.signedUploads.length = 0;
      storage.failRemove = false;
      storage.failSigning = false;
      storage.failLookup = false;
      storage.removeCalls = 0;
    });

    describe("access", () => {
      it("requires authentication and a content permission", async () => {
        assert.equal((await call(null, "GET", "/overview")).status, 401);
        const nobody = await contributor("Nobody", []);
        assert.equal((await call(nobody, "GET", "/overview")).status, 403);
        // content.edit_assigned is not a working permission yet.
        const assigned = await contributor("Assigned", [
          "content.edit_assigned",
        ]);
        assert.equal((await call(assigned, "GET", "/messages")).status, 403);
        assert.equal(
          (await call(assigned, "POST", "/messages", complete("X"))).status,
          403,
        );
      });

      it("the public routes need no account and expose no drafts", async () => {
        const author = await contributor("Ann");
        await draft(author);
        const list = await pub<PublicMessageListResponse>("/messages");
        assert.equal(list.status, 200);
        assert.equal(list.body.total, 0);
        assert.equal((await pub("/messages/walking-in-grace")).status, 404);
      });

      it("rejects mass assignment and unknown fields", async () => {
        const author = await contributor("Ann");
        for (const bad of [
          { ...complete("A"), status: "PUBLISHED" },
          { ...complete("A"), authorId: author.userId },
          { ...complete("A"), slug: "chosen" },
          { ...complete("A"), liveRevisionId: "x" },
        ]) {
          assert.equal(
            (await call(author, "POST", "/messages", bad)).status,
            400,
          );
        }
        const m = await draft(author);
        const r = await call(author, "PATCH", `/messages/${m.id}`, {
          expectedVersion: 1,
          status: "APPROVED",
        });
        assert.equal(r.status, 400);
      });
    });

    describe("workflow", () => {
      it("runs draft → submitted → approved → published and records the review", async () => {
        const author = await contributor("Ann");
        const reviewer = await pastor();
        const m = await draft(author);
        assert.equal(m.status, "DRAFT");
        assert.deepEqual(m.actions, ["submit"]);
        const published = await publish(author, reviewer, m);
        assert.equal(published.status, "PUBLISHED");
        assert.equal(published.liveRevisionNumber, 1);
        const reviews = await db.messageReview.findMany();
        assert.equal(reviews.length, 1);
        assert.equal(reviews[0]?.decision, "APPROVED");
        const live = await pub<PublicMessage>(`/messages/${m.slug}`);
        assert.equal(live.status, 200);
        assert.equal(live.body.title, "Walking in Grace");
        assert.equal(live.body.authorName, "Ann Account");
        assert.ok(
          !("authorId" in live.body),
          "no internal ids on the public API",
        );
      });

      it("only the right people may do each step", async () => {
        const author = await contributor("Ann");
        const other = await contributor("Bob");
        const reviewer = await pastor();
        const m = await draft(author);
        assert.equal(
          (await act(other, m, "submit")).status,
          404,
          "others cannot even see it",
        );
        assert.equal(
          (await act(reviewer, m, "submit")).status,
          404,
          "drafts are private to the author",
        );
        const submitted = (await act(author, m, "submit")).body;
        assert.equal((await act(author, submitted, "approve")).status, 403);
        assert.equal((await act(other, submitted, "approve")).status, 404);
        const approved = (await act(reviewer, submitted, "approve")).body;
        assert.equal((await act(author, approved, "publish")).status, 403);
        assert.equal((await act(reviewer, approved, "publish")).status, 200);
      });

      it("refuses an incomplete submission and a missing change note", async () => {
        const author = await contributor("Ann");
        const reviewer = await pastor();
        const empty = (
          await call<MessageDetail>(author, "POST", "/messages", {
            title: "Bare",
          })
        ).body;
        assert.equal(code(await act(author, empty, "submit")), "INCOMPLETE");
        const m = await draft(author);
        const submitted = (await act(author, m, "submit")).body;
        assert.equal(
          code(await act(reviewer, submitted, "requestChanges")),
          "NOTE_REQUIRED",
        );
        const back = await act(
          reviewer,
          submitted,
          "requestChanges",
          "Cite the passage.",
        );
        assert.equal(back.body.status, "CHANGES_REQUESTED");
        assert.equal(back.body.reviews[0]?.note, "Cite the passage.");
        // The author fixes it and resubmits.
        const fixed = await call<MessageDetail>(
          author,
          "PATCH",
          `/messages/${m.id}`,
          {
            expectedVersion: back.body.version,
            excerpt: "Better.",
          },
        );
        assert.equal(fixed.body.status, "CHANGES_REQUESTED");
        assert.equal(
          (await act(author, fixed.body, "submit")).body.status,
          "SUBMITTED",
        );
      });

      it("a message under review cannot be edited; withdrawing returns it to draft", async () => {
        const author = await contributor("Ann");
        const m = await draft(author);
        const s = (await act(author, m, "submit")).body;
        const edit = await call(author, "PATCH", `/messages/${m.id}`, {
          expectedVersion: s.version,
          title: "Sneaky",
        });
        assert.equal(edit.status, 409);
        assert.equal(code(edit), "NOT_EDITABLE");
        assert.equal((await act(author, s, "withdraw")).body.status, "DRAFT");
      });

      it("wrong state is 409, stale version is 409", async () => {
        const author = await contributor("Ann");
        const reviewer = await pastor();
        const m = await draft(author);
        assert.equal(
          code(await act(reviewer, m, "publish")),
          "NOT_FOUND",
          "unsubmitted: invisible",
        );
        const s = (await act(author, m, "submit")).body;
        assert.equal(
          code(await act(reviewer, s, "publish")),
          "INVALID_TRANSITION",
        );
        assert.equal(
          code(await act(reviewer, m, "approve")),
          "VERSION_CONFLICT",
        );
      });
    });

    describe("revisions and re-approval", () => {
      it("editing published content discards approval and keeps the live revision until re-published", async () => {
        const author = await contributor("Ann");
        const reviewer = await pastor();
        const published = await publish(author, reviewer, await draft(author));

        const edited = await call<MessageDetail>(
          author,
          "PATCH",
          `/messages/${published.id}`,
          {
            expectedVersion: published.version,
            body: "Completely new text.",
          },
        );
        assert.equal(edited.status, 200);
        assert.equal(edited.body.status, "DRAFT");
        assert.equal(edited.body.approvedAt, null);
        assert.equal(edited.body.isLive, true);
        assert.equal(edited.body.hasUnpublishedChanges, true);
        assert.ok(
          !edited.body.actions.includes("publish"),
          "cannot publish without re-approval",
        );

        const stillLive = await pub<PublicMessage>(
          `/messages/${published.slug}`,
        );
        assert.match(
          stillLive.body.body,
          /Grace upon grace/,
          "old revision stays public",
        );
        assert.doesNotMatch(stillLive.body.body, /Completely new/);

        const again = await publish(author, reviewer, edited.body);
        assert.equal(again.liveRevisionNumber, 2);
        const updated = await pub<PublicMessage>(`/messages/${published.slug}`);
        assert.match(updated.body.body, /Completely new/);
        assert.equal(
          await db.messageRevision.count({
            where: { messageId: published.id },
          }),
          2,
        );
      });

      it("revisions are immutable in PostgreSQL", async () => {
        const author = await contributor("Ann");
        const reviewer = await pastor();
        await publish(author, reviewer, await draft(author));
        await assert.rejects(
          db.messageRevision.updateMany({ data: { title: "tampered" } }),
          /immutable/,
        );
        await assert.rejects(db.messageRevision.deleteMany(), /immutable/);
      });

      it("an unchanged save does not discard an approval or bump the version", async () => {
        const author = await contributor("Ann");
        const reviewer = await pastor();
        const m = await draft(author);
        const s = (await act(author, m, "submit")).body;
        const approved = (await act(reviewer, s, "approve")).body;
        const same = await call<MessageDetail>(
          author,
          "PATCH",
          `/messages/${m.id}`,
          {
            expectedVersion: approved.version,
            title: m.title,
            body: m.body,
          },
        );
        assert.equal(same.body.status, "APPROVED");
        assert.equal(same.body.version, approved.version);
      });

      it("unpublish, archive and restore control public visibility", async () => {
        const author = await contributor("Ann");
        const reviewer = await pastor();
        const p = await publish(author, reviewer, await draft(author));
        const un = (await act(reviewer, p, "unpublish")).body;
        assert.equal(un.status, "UNPUBLISHED");
        assert.equal((await pub(`/messages/${p.slug}`)).status, 404);
        const re = (await act(reviewer, un, "publish")).body;
        assert.equal(re.liveRevisionNumber, 2);
        assert.equal((await pub(`/messages/${p.slug}`)).status, 200);
        const arch = (await act(reviewer, re, "archive")).body;
        assert.equal(arch.status, "ARCHIVED");
        assert.equal((await pub(`/messages/${p.slug}`)).status, 404);
        const edit = await call(author, "PATCH", `/messages/${p.id}`, {
          expectedVersion: arch.version,
          title: "x",
        });
        assert.equal(edit.status, 409);
        const restored = (await act(reviewer, arch, "restore")).body;
        assert.equal(restored.status, "DRAFT");
        assert.equal(restored.approvedAt, null);
      });

      it("a contributor cannot unpublish or archive", async () => {
        const author = await contributor("Ann");
        const reviewer = await pastor();
        const p = await publish(author, reviewer, await draft(author));
        assert.equal((await act(author, p, "unpublish")).status, 403);
        assert.equal((await act(author, p, "archive")).status, 403);
      });

      it("an editor (review + publish) can edit another person's submitted message", async () => {
        const author = await contributor("Ann");
        const reviewer = await pastor();
        const s = (await act(author, await draft(author), "submit")).body;
        // SUBMITTED itself is not editable; request changes first.
        const cr = (await act(reviewer, s, "requestChanges", "Please adjust."))
          .body;
        const r = await call<MessageDetail>(
          reviewer,
          "PATCH",
          `/messages/${cr.id}`,
          {
            expectedVersion: cr.version,
            excerpt: "Pastor's edit.",
          },
        );
        assert.equal(r.status, 200);
        assert.equal(r.body.excerpt, "Pastor's edit.");
        // A reviewer without publish cannot.
        const only = await pastor(["content.review"]);
        const denied = await call(only, "PATCH", `/messages/${cr.id}`, {
          expectedVersion: r.body.version,
          excerpt: "no",
        });
        assert.equal(denied.status, 403);
      });
    });

    describe("fields", () => {
      it("derives unique slugs and freezes the slug after first publication", async () => {
        const author = await contributor("Ann");
        const reviewer = await pastor();
        const a = await draft(author, "Same Title");
        const b = await draft(author, "Same Title");
        assert.equal(a.slug, "same-title");
        assert.equal(b.slug, "same-title-2");
        const p = await publish(author, reviewer, a);
        const renamed = await call<MessageDetail>(
          author,
          "PATCH",
          `/messages/${p.id}`,
          {
            expectedVersion: p.version,
            title: "A New Title",
          },
        );
        assert.equal(
          renamed.body.slug,
          "same-title",
          "published URLs never change",
        );
        const c = await call<MessageDetail>(
          author,
          "PATCH",
          `/messages/${b.id}`,
          {
            expectedVersion: b.version,
            title: "Renamed Draft",
          },
        );
        assert.equal(
          c.body.slug,
          "renamed-draft",
          "an unpublished draft follows its title",
        );
      });

      it("validates Scripture references and stores them canonically", async () => {
        const author = await contributor("Ann");
        for (const bad of [
          [{ book: "ROM", chapter: 99 }],
          [{ book: "XXX", chapter: 1 }],
          [{ book: "ROM", chapter: 8, verseStart: 30, verseEnd: 28 }],
          [{ book: "ROM", chapter: 0 }],
          "Romans 8",
        ]) {
          const r = await call(
            author,
            "POST",
            "/messages",
            complete("S", { scripture: bad }),
          );
          assert.equal(r.status, 400, JSON.stringify(bad));
        }
        const m = await draft(author, "Scripture", {
          scripture: [
            { book: "JHN", chapter: 3, verseStart: 16, verseEnd: null },
            { book: "ROM", chapter: 8, verseStart: 28, verseEnd: 30 },
            { book: "ROM", chapter: 8, verseStart: 28, verseEnd: 30 },
          ],
        });
        assert.equal(m.scripture.length, 2, "duplicates collapse");
        assert.equal(
          m.scripture[0]?.book,
          "JHN",
          "Bible order, not input order",
        );
      });

      it("limits topics and normalizes them", async () => {
        const author = await contributor("Ann");
        const many = ["a", "b", "c", "d", "e", "f"];
        assert.equal(
          (
            await call(
              author,
              "POST",
              "/messages",
              complete("T", { topics: many }),
            )
          ).status,
          400,
        );
        const m = await draft(author, "Topics", {
          topics: ["Grace", "grace", "  Faith  "],
        });
        assert.deepEqual(m.topics.map((t) => t.slug).sort(), [
          "faith",
          "grace",
        ]);
      });

      it("stores Markdown as text and rejects control characters", async () => {
        const author = await contributor("Ann");
        const xss = "<script>alert(1)</script> [x](javascript:alert(1))";
        const m = await draft(author, "Safe", { body: xss });
        assert.equal(
          m.body,
          xss,
          "stored as text; rendering is escaped by the app",
        );
        const bad = await call(
          author,
          "POST",
          "/messages",
          complete("Bad", { body: "a\u0000b" }),
        );
        assert.equal(bad.status, 400);
      });
    });

    describe("visibility and listing", () => {
      it("scopes lists to the caller, with search, filter and pagination", async () => {
        const ann = await contributor("Ann");
        const bob = await contributor("Bob");
        const reviewer = await pastor();
        await draft(ann, "Alpha Sermon");
        await draft(ann, "Beta Sermon");
        await draft(bob, "Gamma Sermon");
        const mine = await call<{ items: { title: string }[]; total: number }>(
          ann,
          "GET",
          "/messages",
        );
        assert.equal(mine.body.total, 2);
        const search = await call<{ total: number }>(
          ann,
          "GET",
          "/messages?q=alpha",
        );
        assert.equal(search.body.total, 1);
        const paged = await call<{ items: unknown[]; total: number }>(
          ann,
          "GET",
          "/messages?pageSize=1&page=2",
        );
        assert.equal(paged.body.items.length, 1);
        assert.equal(paged.body.total, 2);
        const none = await call<{ total: number }>(
          reviewer,
          "GET",
          "/messages",
        );
        assert.equal(none.body.total, 0, "never-submitted drafts are private");
        const listed = (
          await call<{ items: { id: string }[] }>(bob, "GET", "/messages")
        ).body.items[0];
        assert.ok(listed);
        const m = (
          await call<MessageDetail>(bob, "GET", `/messages/${listed.id}`)
        ).body;
        assert.equal((await act(bob, m, "submit")).status, 200);
        const queue = await call<{ total: number }>(
          reviewer,
          "GET",
          "/messages?status=SUBMITTED",
        );
        assert.equal(queue.body.total, 1);
        assert.equal((await call(ann, "GET", `/messages/${m.id}`)).status, 404);
        const overview = await call<{
          counts: { total: number; pendingReview: number };
        }>(reviewer, "GET", "/overview");
        assert.equal(overview.body.counts.pendingReview, 1);
      });

      it("filters the public list by topic and book, and searches published text only", async () => {
        const author = await contributor("Ann");
        const reviewer = await pastor();
        await publish(
          author,
          reviewer,
          await draft(author, "Grace Alone", {
            topics: ["Grace"],
            scripture: [
              { book: "EPH", chapter: 2, verseStart: 8, verseEnd: 9 },
            ],
          }),
        );
        await publish(
          author,
          reviewer,
          await draft(author, "Hope Rising", {
            topics: ["Hope"],
            body: "A unique-keyword-xyz sermon.",
          }),
        );
        await draft(author, "Hidden Draft", { topics: ["Grace"] });
        const all = await pub<PublicMessageListResponse>("/messages");
        assert.equal(all.body.total, 2);
        assert.equal(
          (await pub<PublicMessageListResponse>("/messages?topic=grace")).body
            .total,
          1,
        );
        assert.equal(
          (await pub<PublicMessageListResponse>("/messages?book=EPH")).body
            .total,
          1,
        );
        assert.equal(
          (
            await pub<PublicMessageListResponse>(
              "/messages?q=unique-keyword-xyz",
            )
          ).body.total,
          1,
        );
        assert.equal(
          (await pub<PublicMessageListResponse>("/messages?q=100%25")).body
            .total,
          0,
          "wildcards are literal",
        );
        assert.equal((await pub("/messages?page=0")).status, 400);
        assert.equal((await pub("/messages/NOT_A_SLUG!")).status, 404);
        const facets = await pub<{ topics: { slug: string }[] }>("/facets");
        assert.deepEqual(facets.body.topics.map((t) => t.slug).sort(), [
          "grace",
          "hope",
        ]);
      });
    });

    describe("concurrency", () => {
      it("two simultaneous edits with the same version: exactly one wins", async () => {
        const author = await contributor("Ann");
        const m = await draft(author);
        const results = await Promise.all(
          ["One", "Two", "Three"].map((title) =>
            call(author, "PATCH", `/messages/${m.id}`, {
              expectedVersion: m.version,
              title,
            }),
          ),
        );
        assert.equal(results.filter((r) => r.status === 200).length, 1);
        assert.equal(
          results.filter((r) => code(r) === "VERSION_CONFLICT").length,
          2,
        );
      });

      it("two simultaneous publishes create exactly one revision", async () => {
        const author = await contributor("Ann");
        const reviewer = await pastor();
        const m = await draft(author);
        const s = (await act(author, m, "submit")).body;
        const a = (await act(reviewer, s, "approve")).body;
        const results = await Promise.all([
          act(reviewer, a, "publish"),
          act(reviewer, a, "publish"),
        ]);
        assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
        assert.equal(
          await db.messageRevision.count({ where: { messageId: m.id } }),
          1,
        );
      });

      it("simultaneous creates with the same title get distinct slugs", async () => {
        const author = await contributor("Ann");
        const rs = await Promise.all(
          [1, 2, 3, 4].map(() =>
            call<MessageDetail>(author, "POST", "/messages", complete("Same")),
          ),
        );
        const ok = rs.filter((r) => r.status === 201);
        assert.equal(new Set(ok.map((r) => r.body.slug)).size, ok.length);
        assert.ok(ok.length >= 1);
      });
    });

    describe("cover uploads", () => {
      it("direct upload → finalize → attach → public cover via a signed URL (no stored URL)", async () => {
        const author = await contributor("Ann");
        const reviewer = await pastor();
        const intent = await upload(author);
        assert.match(intent.path, /^covers\/[0-9a-f-]{36}\.png$/);
        assert.equal(intent.bucket, "message-media");
        assert.ok(
          !JSON.stringify(intent).includes("service"),
          "no service credentials",
        );
        const fin = await call<{ status: string; width: number }>(
          author,
          "POST",
          `/uploads/${intent.uploadId}/finalize`,
        );
        assert.equal(fin.status, 200);
        assert.equal(fin.body.status, "UPLOADED");
        assert.equal(fin.body.width, 640);
        const m = await draft(author, "With Cover", {
          coverMediaId: intent.uploadId,
          coverAlt: "A hill",
        });
        assert.equal(m.cover?.alt, "A hill");
        const row = await db.mediaUpload.findUniqueOrThrow({
          where: { id: intent.uploadId },
        });
        assert.equal(row.status, "ATTACHED");
        assert.equal(row.messageId, m.id);
        assert.ok(
          !JSON.stringify(row).includes("http"),
          "only provider/bucket/path are stored",
        );
        await publish(author, reviewer, m);
        const live = await pub<PublicMessage>(`/messages/${m.slug}`);
        assert.match(
          live.body.cover?.url ?? "",
          /^https:\/\/storage\.test\/message-media\/covers\//,
        );

        // The staff dashboard shows the same cover, signed for that request.
        const engagement = createEngagementService(db, {
          media: createMediaService({
            db,
            storage,
            logger,
            readTtlSeconds: 60,
          }),
        });
        await engagement.record(m.slug, {
          kind: "VIEW",
          visitorId: randomUUID(),
        });
        const { topSermons } = await engagement.report(
          {
            userId: m.author.id,
            permissions: new Set(["analytics.view"]),
          } as unknown as Principal,
          7,
        );
        assert.match(
          topSermons.find((s) => s.slug === m.slug)?.coverUrl ?? "",
          /^https:\/\/storage\.test\/message-media\/covers\//,
        );
      });

      it("finalize is idempotent and waits for the object (retryable)", async () => {
        const author = await contributor("Ann");
        const intent = await call<UploadIntentResponse>(
          author,
          "POST",
          "/uploads",
          {
            contentType: "image/jpeg",
            fileName: "a.jpg",
            size: 100,
          },
        );
        const early = await call(
          author,
          "POST",
          `/uploads/${intent.body.uploadId}/finalize`,
        );
        assert.equal(early.status, 409);
        assert.equal(code(early), "NOT_UPLOADED");
        storage.putObject(
          intent.body.bucket,
          intent.body.path,
          IMAGES.jpeg(),
          "image/jpeg",
        );
        assert.equal(
          (
            await call(
              author,
              "POST",
              `/uploads/${intent.body.uploadId}/finalize`,
            )
          ).status,
          200,
        );
        assert.equal(
          (
            await call(
              author,
              "POST",
              `/uploads/${intent.body.uploadId}/finalize`,
            )
          ).status,
          200,
        );
      });

      it("another user cannot finalize, discard or attach someone else's upload", async () => {
        const ann = await contributor("Ann");
        const bob = await contributor("Bob");
        const intent = await upload(ann);
        assert.equal(
          (await call(bob, "POST", `/uploads/${intent.uploadId}/finalize`))
            .status,
          404,
        );
        assert.equal(
          (await call(bob, "DELETE", `/uploads/${intent.uploadId}`)).status,
          404,
        );
        await call(ann, "POST", `/uploads/${intent.uploadId}/finalize`);
        const r = await call(
          bob,
          "POST",
          "/messages",
          complete("Steal", { coverMediaId: intent.uploadId }),
        );
        assert.equal(r.status, 400);
        assert.equal(code(r), "COVER_NOT_AVAILABLE");
      });

      it("an upload attached to one message cannot be used by another", async () => {
        const ann = await contributor("Ann");
        const intent = await upload(ann);
        await call(ann, "POST", `/uploads/${intent.uploadId}/finalize`);
        await draft(ann, "First", { coverMediaId: intent.uploadId });
        const second = await call(
          ann,
          "POST",
          "/messages",
          complete("Second", { coverMediaId: intent.uploadId }),
        );
        assert.equal(second.status, 400);
      });

      it("rejects fake ids, client-chosen paths and unfinalized uploads", async () => {
        const ann = await contributor("Ann");
        const fake = await call(
          ann,
          "POST",
          "/messages",
          complete("F", {
            coverMediaId: "11111111-1111-4111-8111-111111111111",
          }),
        );
        assert.equal(code(fake), "COVER_NOT_AVAILABLE");
        assert.equal(
          (
            await call(
              ann,
              "POST",
              "/messages",
              complete("F", { coverMediaId: "covers/x.png" }),
            )
          ).status,
          400,
        );
        const withPath = await call(ann, "POST", "/uploads", {
          contentType: "image/png",
          fileName: "a.png",
          size: 10,
          path: "../../etc",
          bucket: "other",
        });
        assert.equal(
          withPath.status,
          400,
          "client cannot choose bucket or path",
        );
        const pending = await call<UploadIntentResponse>(
          ann,
          "POST",
          "/uploads",
          {
            contentType: "image/png",
            fileName: "a.png",
            size: 10,
          },
        );
        const r = await call(
          ann,
          "POST",
          "/messages",
          complete("P", { coverMediaId: pending.body.uploadId }),
        );
        assert.equal(code(r), "COVER_NOT_AVAILABLE", "must be finalized first");
      });

      it("refuses disallowed types and sizes BEFORE issuing any authorization", async () => {
        const ann = await contributor("Ann");
        const cases: [string, string, number][] = [
          ["image/svg+xml", "a.svg", 100],
          ["image/gif", "a.gif", 100],
          ["application/pdf", "a.pdf", 100],
          ["image/png", "a.png", 6 * 1024 * 1024],
          ["image/png", "a.png", 0],
          ["image/png", "a.jpg", 100],
          ["image/png", "../../a.png\u0000.exe", 100],
        ];
        for (const [contentType, fileName, size] of cases) {
          const r = await call(ann, "POST", "/uploads", {
            contentType,
            fileName,
            size,
          });
          assert.equal(r.status, 400, `${contentType} ${fileName} ${size}`);
        }
        assert.equal(storage.signedUploads.length, 0);
        assert.equal(await db.mediaUpload.count(), 0);
      });

      it("a file that is not the image it claims to be is rejected and scheduled for removal", async () => {
        const ann = await contributor("Ann");
        const intent = await upload(
          ann,
          IMAGES.script(),
          "image/png",
          "cover.png",
        );
        const r = await call(
          ann,
          "POST",
          `/uploads/${intent.uploadId}/finalize`,
        );
        assert.equal(r.status, 422);
        assert.equal(code(r), "NOT_AN_IMAGE");
        const row = await db.mediaUpload.findUniqueOrThrow({
          where: { id: intent.uploadId },
        });
        assert.equal(row.status, MediaUploadStatus.CLEANUP_PENDING);
        // A type that differs from the authorized one is refused as well.
        const jpegAsPng = await upload(
          ann,
          IMAGES.jpeg(),
          "image/png",
          "x.png",
        );
        assert.equal(
          code(
            await call(ann, "POST", `/uploads/${jpegAsPng.uploadId}/finalize`),
          ),
          "NOT_AN_IMAGE",
        );
        const report = await runMediaCleanup(
          { db, storage, logger },
          { dryRun: false, limit: 50 },
        );
        assert.equal(report.removed, 2);
        assert.equal(storage.objects.size, 0);
      });

      it("oversize actual files are rejected at finalize even if the claim was small", async () => {
        const ann = await contributor("Ann");
        const big = new Uint8Array(5 * 1024 * 1024 + 1);
        big.set(IMAGES.png());
        const intent = await call<UploadIntentResponse>(
          ann,
          "POST",
          "/uploads",
          {
            contentType: "image/png",
            fileName: "a.png",
            size: 1000,
          },
        );
        storage.putObject(
          intent.body.bucket,
          intent.body.path,
          big,
          "image/png",
        );
        assert.equal(
          code(
            await call(
              ann,
              "POST",
              `/uploads/${intent.body.uploadId}/finalize`,
            ),
          ),
          "FILE_TOO_LARGE",
        );
      });

      it("an expired intent cannot be finalized", async () => {
        const ann = await contributor("Ann");
        const intent = await upload(ann);
        await db.mediaUpload.update({
          where: { id: intent.uploadId },
          data: { expiresAt: new Date(Date.now() - 1000) },
        });
        assert.equal(
          code(await call(ann, "POST", `/uploads/${intent.uploadId}/finalize`)),
          "UPLOAD_EXPIRED",
        );
      });

      it("authorization failure is recorded for cleanup and reported as 503", async () => {
        const ann = await contributor("Ann");
        storage.failSigning = true;
        const r = await call(ann, "POST", "/uploads", {
          contentType: "image/png",
          fileName: "a.png",
          size: 10,
        });
        assert.equal(r.status, 503);
        const row = await db.mediaUpload.findFirstOrThrow();
        assert.equal(row.status, MediaUploadStatus.CLEANUP_PENDING);
      });

      it("limits outstanding uploads per user", async () => {
        const ann = await contributor("Ann");
        for (let i = 0; i < 20; i += 1) {
          const r = await call(ann, "POST", "/uploads", {
            contentType: "image/png",
            fileName: "a.png",
            size: 10,
          });
          assert.equal(r.status, 201);
        }
        const r = await call(ann, "POST", "/uploads", {
          contentType: "image/png",
          fileName: "a.png",
          size: 10,
        });
        assert.equal(r.status, 429);
      });

      it("uploads answer 503 when storage is not configured", async () => {
        const media = createMediaService({
          db,
          storage: undefined,
          logger,
          readTtlSeconds: 60,
        });
        const principal = {
          userId: "00000000-0000-4000-8000-000000000000",
          permissions: new Set(["content.submit"]),
        } as unknown as Principal;
        await assert.rejects(
          media.createUploadIntent(principal, {
            contentType: "image/png",
            fileName: "a.png",
            size: 1,
          }),
          (e: { statusCode?: number; code?: string }) =>
            e.statusCode === 503 && e.code === "STORAGE_NOT_CONFIGURED",
        );
      });
    });

    describe("cleanup", () => {
      const later = (days: number) => () =>
        new Date(Date.now() + days * 86_400_000);

      it("dry run changes nothing; a real run removes only orphans", async () => {
        const ann = await contributor("Ann");
        const orphan = await upload(ann);
        await call(ann, "POST", `/uploads/${orphan.uploadId}/finalize`);
        const used = await upload(ann);
        await call(ann, "POST", `/uploads/${used.uploadId}/finalize`);
        const m = await draft(ann, "Keeper", { coverMediaId: used.uploadId });
        const expired = await upload(ann);
        await db.mediaUpload.update({
          where: { id: expired.uploadId },
          data: { expiresAt: new Date(Date.now() - 3 * 3600_000) },
        });

        const dry = await runMediaCleanup(
          { db, storage, logger, now: later(2) },
          { dryRun: true, limit: 50 },
        );
        assert.equal(dry.dryRun, true);
        assert.equal(dry.scheduledUnattached, 1);
        assert.equal(dry.scheduledExpired, 1);
        assert.equal(storage.removeCalls, 0);
        assert.equal(
          await db.mediaUpload.count({ where: { status: "CLEANUP_PENDING" } }),
          0,
        );

        const real = await runMediaCleanup(
          { db, storage, logger, now: later(2) },
          { dryRun: false, limit: 50 },
        );
        assert.equal(real.removed, 2);
        assert.equal(
          storage.has(used.bucket, used.path),
          true,
          "attached media survives",
        );
        assert.equal(storage.has(orphan.bucket, orphan.path), false);
        const keep = await db.mediaUpload.findUniqueOrThrow({
          where: { id: used.uploadId },
        });
        assert.equal(keep.status, "ATTACHED");
        assert.equal(keep.messageId, m.id);
      });

      it("a failed removal stays pending and is retried; success only then marks DELETED", async () => {
        const ann = await contributor("Ann");
        const intent = await upload(ann);
        await call(ann, "DELETE", `/uploads/${intent.uploadId}`);
        storage.failRemove = true;
        const first = await runMediaCleanup(
          { db, storage, logger },
          { dryRun: false, limit: 10 },
        );
        assert.equal(first.failed, 1);
        let row = await db.mediaUpload.findUniqueOrThrow({
          where: { id: intent.uploadId },
        });
        assert.equal(row.status, "CLEANUP_PENDING");
        assert.equal(row.cleanupAttempts, 1);
        assert.equal(row.lastCleanupError, "STORAGE_REMOVE_FAILED");
        assert.ok(
          row.nextCleanupAt && row.nextCleanupAt.getTime() > Date.now(),
          "backoff",
        );
        assert.equal(storage.has(intent.bucket, intent.path), true);

        storage.failRemove = false;
        const early = await runMediaCleanup(
          { db, storage, logger },
          { dryRun: false, limit: 10 },
        );
        assert.equal(early.removed, 0, "not retried before its backoff time");
        const retry = await runMediaCleanup(
          { db, storage, logger, now: later(1) },
          { dryRun: false, limit: 10 },
        );
        assert.equal(retry.removed, 1);
        row = await db.mediaUpload.findUniqueOrThrow({
          where: { id: intent.uploadId },
        });
        assert.equal(row.status, "DELETED");
        assert.ok(row.deletedAt);
        assert.equal(storage.has(intent.bucket, intent.path), false);
      });

      it("never removes media that content still references, even if wrongly scheduled", async () => {
        const ann = await contributor("Ann");
        const intent = await upload(ann);
        await call(ann, "POST", `/uploads/${intent.uploadId}/finalize`);
        await draft(ann, "Covered", { coverMediaId: intent.uploadId });
        await db.mediaUpload.update({
          where: { id: intent.uploadId },
          data: { status: "CLEANUP_PENDING", cleanupReason: "TEST" },
        });
        const r = await runMediaCleanup(
          { db, storage, logger },
          { dryRun: false, limit: 10 },
        );
        assert.equal(r.skippedReferenced, 1);
        assert.equal(r.removed, 0);
        assert.equal(storage.removeCalls, 0);
        assert.equal(storage.has(intent.bucket, intent.path), true);
      });

      it("a replaced cover is removed only when no message or revision uses it", async () => {
        const ann = await contributor("Ann");
        const reviewer = await pastor();
        const first = await upload(ann);
        await call(ann, "POST", `/uploads/${first.uploadId}/finalize`);
        const m = await publish(
          ann,
          reviewer,
          await draft(ann, "Cov", { coverMediaId: first.uploadId }),
        );
        const second = await upload(ann, IMAGES.webp(), "image/webp", "b.webp");
        await call(ann, "POST", `/uploads/${second.uploadId}/finalize`);
        const edited = await call<MessageDetail>(
          ann,
          "PATCH",
          `/messages/${m.id}`,
          {
            expectedVersion: m.version,
            coverMediaId: second.uploadId,
          },
        );
        assert.equal(edited.status, 200);
        // The old cover is still the LIVE revision's cover: it must survive.
        const r = await runMediaCleanup(
          { db, storage, logger, now: later(3) },
          { dryRun: false, limit: 10 },
        );
        assert.equal(r.scheduledUnreferenced, 0);
        assert.equal(storage.has(first.bucket, first.path), true);
      });
    });
  },
);
