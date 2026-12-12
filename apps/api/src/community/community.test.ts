import { lock, LockKeys } from "../infrastructure/advisory-locks.js";
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { UserStatus } from "@repo/db";
import type {
  AdminAnnouncement,
  ModerationListResponse,
  MyCommentsResponse,
  PublicAnnouncementListResponse,
  PublicCommentListResponse,
} from "@repo/types";
import {
  createHarness,
  databaseSkip,
  type Harness,
} from "../test-support/harness.js";
import type { TestAccount } from "../test-support/privileged-accounts.js";

describe("community", { skip: databaseSkip }, () => {
  let h: Harness;
  let staff: TestAccount;
  let alice: TestAccount;
  let bob: TestAccount;
  let sequence = 0;

  before(async () => {
    h = await createHarness();
    staff = await h.pastor([
      "comments.moderate",
      "announcements.manage",
      "content.submit",
      "content.review",
      "content.publish",
    ]);
    alice = await h.member("Alice");
    bob = await h.member("Bob");
  });
  after(async () => {
    await h.close();
  });

  /** A published sermon, made the way staff make one. */
  async function sermon(): Promise<string> {
    const token = h.adminToken(staff);
    const base = "/v1/admin/content/messages";
    type Reply = { id: string; slug: string; version: number };
    const made = await h.request<Reply>("POST", base, token, {
      title: `Sermon ${(sequence += 1)}`,
      excerpt: "About grace.",
      body: "Grace and peace to you.",
      scripture: [{ book: "ROM", chapter: 8 }],
    });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    let version = made.body.version;
    for (const action of ["submit", "approve", "publish"]) {
      const moved = await h.request<Reply>(
        "POST",
        `${base}/${made.body.id}/actions/${action}`,
        token,
        { expectedVersion: version },
      );
      assert.equal(moved.status, 200, JSON.stringify(moved.body));
      version = moved.body.version;
    }
    return made.body.slug;
  }

  const member = <T = { id: string }>(
    who: TestAccount,
    method: string,
    path: string,
    body?: unknown,
  ) => h.request<T>(method, `/v1/public${path}`, h.memberToken(who), body);

  const admin = <T = Record<string, unknown>>(
    method: string,
    path: string,
    body?: unknown,
  ) => h.request<T>(method, `/v1/admin${path}`, h.adminToken(staff), body);

  const read = async (slug: string) =>
    (
      await h.request<PublicCommentListResponse>(
        "GET",
        `/v1/content/messages/${slug}/comments`,
        null,
      )
    ).body;

  async function post(
    who: TestAccount,
    slug: string,
    body: string,
    replyTo?: string,
  ): Promise<string> {
    const reply = await member(who, "POST", `/sermons/${slug}/comments`, {
      body,
      ...(replyTo === undefined ? {} : { replyTo }),
    });
    assert.equal(reply.status, 201, JSON.stringify(reply.body));
    return reply.body.id;
  }

  it("shows plain-text comments with names, never database ids", async () => {
    const slug = await sermon();
    const text = '<script>alert("x")</script>';
    const id = await post(alice, slug, text);
    await post(bob, slug, "Amen.", id);

    const list = await read(slug);
    assert.equal(list.total, 1);
    assert.equal(list.items[0]?.body, text);
    assert.equal(list.items[0]?.author, "Alice");
    assert.equal(list.items[0]?.replies[0]?.author, "Bob");
    assert.ok(!JSON.stringify(list).includes(alice.userId));
    const row = await h.db.comment.findUniqueOrThrow({
      where: { publicId: id },
    });
    assert.ok(!JSON.stringify(list).includes(row.id));
  });

  it("allows one level of replies, on the same sermon only", async () => {
    const [first, second] = [await sermon(), await sermon()];
    const top = await post(alice, first, "Top");
    const reply = await post(bob, first, "Reply", top);

    const deeper = await member(alice, "POST", `/sermons/${first}/comments`, {
      body: "Deeper",
      replyTo: reply,
    });
    assert.equal(deeper.code, "REPLY_DEPTH");
    const across = await member(alice, "POST", `/sermons/${second}/comments`, {
      body: "Across",
      replyTo: top,
    });
    assert.equal(across.status, 404);

    // PostgreSQL refuses both too.
    const rows = await h.db.comment.findMany({
      where: { publicId: { in: [reply] } },
    });
    await assert.rejects(
      h.db.comment.create({
        data: {
          messageId: rows[0]!.messageId,
          authorId: alice.userId,
          parentId: rows[0]!.id,
          body: "Too deep",
        },
      }),
    );
  });

  it("refuses duplicates, even when submitted together", async () => {
    const slug = await sermon();
    const replies = await Promise.all(
      [1, 2, 3].map(() =>
        member(alice, "POST", `/sermons/${slug}/comments`, { body: "Once" }),
      ),
    );
    assert.deepEqual(replies.map((r) => r.status).sort(), [201, 409, 409]);
    for (const body of ["", "   ", "x".repeat(2001)]) {
      const bad = await member(alice, "POST", `/sermons/${slug}/comments`, {
        body,
      });
      assert.equal(bad.status, 400);
    }
  });

  it("lets only the author edit or delete, within the window", async () => {
    const slug = await sermon();
    const id = await post(alice, slug, "Mine");

    assert.equal(
      (await member(bob, "PATCH", `/comments/${id}`, { body: "Bob" })).status,
      404,
    );
    assert.equal((await member(bob, "DELETE", `/comments/${id}`)).status, 404);

    const edited = await member(alice, "PATCH", `/comments/${id}`, {
      body: "Mine, edited",
    });
    assert.equal(edited.status, 200);
    assert.equal((await read(slug)).items[0]?.edited, true);
    const mine = await member<MyCommentsResponse>(
      alice,
      "GET",
      `/sermons/${slug}/comments/mine`,
    );
    assert.equal(mine.body.comments[0]?.id, id);
    assert.notEqual(mine.body.comments[0]?.editableUntil, null);

    await h.db.comment.update({
      where: { publicId: id },
      data: { createdAt: new Date(Date.now() - 16 * 60_000) },
    });
    const late = await member(alice, "PATCH", `/comments/${id}`, {
      body: "Too late",
    });
    assert.equal(late.code, "EDIT_WINDOW_CLOSED");

    await post(bob, slug, "Reply", id);
    assert.equal(
      (await member(alice, "DELETE", `/comments/${id}`)).status,
      200,
    );
    const after = (await read(slug)).items[0];
    assert.equal(after?.body, null);
    assert.equal(after?.author, null);
    assert.equal(after?.replies.length, 1);
  });

  it("takes reports once and moderates without leaking hidden text", async () => {
    const slug = await sermon();
    const id = await post(alice, slug, "Questionable words");

    const own = await member(alice, "POST", `/comments/${id}/reports`, {});
    assert.equal(own.code, "CANNOT_REPORT");
    for (let i = 0; i < 2; i += 1) {
      const sent = await member(bob, "POST", `/comments/${id}/reports`, {
        reason: "Unkind",
      });
      assert.equal(sent.status, 200);
    }
    const queue = await admin<ModerationListResponse>("GET", "/comments");
    const entry = queue.body.items.find((c) => c.id === id);
    assert.equal(entry?.openReports, 1);
    assert.deepEqual(entry?.reasons, ["Unkind"]);

    assert.equal(
      (await admin("POST", `/comments/${id}/actions/hide`)).status,
      200,
    );
    assert.ok(!JSON.stringify(await read(slug)).includes("Questionable"));
    assert.equal(
      (await admin("POST", `/comments/${id}/actions/hide`)).code,
      "INVALID_TRANSITION",
    );
    await admin("POST", `/comments/${id}/actions/restore`);
    assert.equal((await read(slug)).total, 1);
    await admin("POST", `/comments/${id}/actions/remove`);
    assert.equal((await read(slug)).total, 0);
    assert.equal(
      (await admin("POST", `/comments/${id}/actions/restore`)).code,
      "INVALID_TRANSITION",
    );
    const row = await h.db.comment.findUniqueOrThrow({
      where: { publicId: id },
    });
    assert.equal(row.body, "");
  });

  it("never shows a reserved or invisible name, from either source", async () => {
    const slug = await sermon();
    const titled = await h.member("Pastor");
    const run = await h.member("Kemi");
    await post(titled, slug, "From a titled first name");
    await h.db.user.update({
      where: { id: run.userId },
      data: { displayName: "PastorJohn" },
    });
    await post(run, slug, "From a stored title");
    const list = await read(slug);
    assert.deepEqual(
      list.items.map((c) => c.author),
      ["Member", "Kemi"],
    );
    const me = await member<{ displayName: string | null }>(run, "GET", "/me");
    assert.equal(me.body.displayName, null);
    for (const displayName of ["PastorJohn", "Pas\u200btor", "\u200b\u200b"]) {
      const reply = await member(run, "PATCH", "/me", { displayName });
      assert.equal(reply.status, 400, JSON.stringify(displayName));
    }
  });

  it("refuses comments that show nothing", async () => {
    const slug = await sermon();
    for (const body of ["\u200b", "  \u2060\n \u3164 ", "\u2800\u2800"]) {
      const reply = await member(alice, "POST", `/sermons/${slug}/comments`, {
        body,
      });
      assert.equal(reply.status, 400, JSON.stringify(body));
    }
    const id = await post(alice, slug, "Visible");
    const emptied = await member(alice, "PATCH", `/comments/${id}`, {
      body: "\u200b",
    });
    assert.equal(emptied.status, 400);
    assert.equal((await read(slug)).total, 1);
  });

  const openReports = async (id: string) => {
    const queue = await admin<ModerationListResponse>(
      "GET",
      "/comments?pageSize=30",
    );
    return queue.body.items.find((c) => c.id === id)?.openReports ?? 0;
  };
  const allReports = (id: string) =>
    h.db.commentReport.findMany({
      where: { comment: { publicId: id } },
      orderBy: { createdAt: "asc" },
    });

  it("closes open reports when the author deletes the comment", async () => {
    const slug = await sermon();
    const id = await post(alice, slug, "Deleted after a report");
    await member(bob, "POST", `/comments/${id}/reports`, { reason: "r" });
    assert.equal(await openReports(id), 1);
    await member(alice, "DELETE", `/comments/${id}`);
    assert.equal(await openReports(id), 0);
    const [report] = await allReports(id);
    assert.ok(report?.resolvedAt);
    assert.equal(report.resolvedById, alice.userId);
  });

  it("orders the queue by report time, not comment age", async () => {
    const slug = await sermon();
    const older = await post(alice, slug, "Older comment");
    const newer = await post(alice, slug, "Newer comment");
    const report = (id: string) =>
      member(bob, "POST", `/comments/${id}/reports`, {});
    await report(newer);
    await report(older);
    const queue = await admin<ModerationListResponse>(
      "GET",
      "/comments?pageSize=2",
    );
    assert.deepEqual(
      queue.body.items.map((c) => c.id),
      [older, newer],
    );
  });

  it("lets a changed comment be reported again, keeping history", async () => {
    const slug = await sermon();
    const id = await post(alice, slug, "First wording");
    const report = () =>
      member(bob, "POST", `/comments/${id}/reports`, { reason: "r" });
    await report();
    await admin("POST", `/comments/${id}/actions/dismiss`);

    // Unchanged, including a save of the same text: the dismissal stands.
    await report();
    await member(alice, "PATCH", `/comments/${id}`, { body: "First wording" });
    await report();
    assert.equal(await openReports(id), 0);
    assert.equal((await allReports(id)).length, 1);

    await member(alice, "PATCH", `/comments/${id}`, { body: "Worse wording" });
    await report();
    await report();
    assert.equal(await openReports(id), 1);
    const rows = await allReports(id);
    assert.equal(rows.length, 2);
    assert.ok(rows[0]?.resolvedAt, "the dismissal is still on record");

    // An edit while a report is open adds no second one.
    await member(alice, "PATCH", `/comments/${id}`, { body: "Third wording" });
    await report();
    assert.equal(await openReports(id), 1);
  });

  it("refuses the reply past the limit instead of hiding it", async () => {
    const slug = await sermon();
    const top = await post(alice, slug, "A busy thread");
    const parent = await h.db.comment.findUniqueOrThrow({
      where: { publicId: top },
    });
    await h.db.comment.createMany({
      data: Array.from({ length: 99 }, (_, i) => ({
        messageId: parent.messageId,
        authorId: bob.userId,
        parentId: parent.id,
        body: `Reply ${i}`,
      })),
    });
    const send = (who: TestAccount, body: string) =>
      member(who, "POST", `/sermons/${slug}/comments`, { body, replyTo: top });
    // Two members race for the last place.
    const last = await Promise.all([send(alice, "a"), send(bob, "b")]);
    assert.deepEqual(last.map((r) => r.status).sort(), [201, 409]);
    assert.equal(last.find((r) => r.status === 409)?.code, "REPLY_LIMIT");
    assert.equal((await read(slug)).items[0]?.replies.length, 100);

    await member(alice, "DELETE", `/comments/${top}`);
    assert.equal((await send(alice, "after delete")).status, 404);
  });

  it("refuses a reply to a comment removed while the reply waited", async () => {
    const slug = await sermon();
    const top = await post(alice, slug, "About to go");
    const parent = await h.db.comment.findUniqueOrThrow({
      where: { publicId: top },
    });
    // Stand in for a moderator: hold the comment's lock, remove, then commit.
    const { reply } = await h.db.$transaction(async (tx) => {
      await lock(tx, LockKeys.comment(parent.id));
      const reply = member(bob, "POST", `/sermons/${slug}/comments`, {
        body: "Too late",
        replyTo: top,
      });
      await new Promise((done) => setTimeout(done, 500));
      await tx.comment.update({
        where: { id: parent.id },
        data: { status: "REMOVED", body: "" },
      });
      return { reply };
    });
    assert.equal((await reply).status, 404);
    assert.equal(
      await h.db.comment.count({ where: { parentId: parent.id } }),
      0,
    );
  });

  it("requires comments.moderate and announcements.manage", async () => {
    const outsider = await h.contributor();
    for (const path of ["/comments", "/announcements"]) {
      const reply = await h.request(
        "GET",
        `/v1/admin${path}`,
        h.adminToken(outsider),
      );
      assert.equal(reply.status, 403, path);
      const asMemberToken = await h.request(
        "GET",
        `/v1/admin${path}`,
        h.memberToken(alice),
      );
      assert.equal(asMemberToken.status, 401, path);
    }
  });

  it("stops restricted, suspended and deleted members", async () => {
    const slug = await sermon();
    const dan = await h.member("Dan");
    const id = await post(dan, slug, "Before");

    const restrict = await admin("POST", "/comments/restrictions", {
      userId: dan.userId,
      reason: "Spam",
    });
    assert.equal(restrict.status, 200);
    for (const [method, path] of [
      ["POST", `/sermons/${slug}/comments`],
      ["PATCH", `/comments/${id}`],
    ] as const) {
      const reply = await member(dan, method, path, { body: "Again" });
      assert.equal(reply.code, "COMMENTING_RESTRICTED", method);
    }
    await admin("DELETE", `/comments/restrictions/${dan.userId}`);
    await post(dan, slug, "After");

    // Staff accounts cannot be "restricted" as members.
    const staffTarget = await admin("POST", "/comments/restrictions", {
      userId: staff.userId,
    });
    assert.equal(staffTarget.status, 404);

    const eve = await h.member("Eve", {
      userStatus: UserStatus.SUSPENDED,
    });
    const suspended = await member(eve, "POST", `/sermons/${slug}/comments`, {
      body: "Hi",
    });
    assert.equal(suspended.status, 403);

    await h.deleteMember(dan);
    const names = (await read(slug)).items.map((c) => c.author);
    assert.deepEqual(names, ["Former member", "Former member"]);
    const gone = await member(dan, "POST", `/sermons/${slug}/comments`, {
      body: "Ghost",
    });
    assert.equal(gone.status, 403);
  });

  it("erases a deleted member's report wording but keeps the report", async () => {
    const slug = await sermon();
    const id = await post(alice, slug, "Reported words");
    const gus = await h.member("Gus");
    await member(gus, "POST", `/comments/${id}/reports`, {
      reason: "I am Gus and I object",
    });
    await h.deleteMember(gus);
    const reports = await h.db.commentReport.findMany({
      where: { reporterId: gus.userId },
    });
    assert.equal(reports.length, 1);
    assert.equal(reports[0]?.reason, null);
  });

  it("lets a member choose a safe display name", async () => {
    const slug = await sermon();
    const fay = await h.member("Fay");
    await post(fay, slug, "Hello");
    for (const displayName of ["Pastor Fay", "spam.com", "x"]) {
      const reply = await member(fay, "PATCH", "/me", { displayName });
      assert.equal(reply.status, 400, displayName);
    }
    await member(fay, "PATCH", "/me", { displayName: "F. Jones" });
    assert.equal((await read(slug)).items[0]?.author, "F. Jones");
  });

  it("shows announcements only inside their publication window", async () => {
    const make = async (title: string, extra: Record<string, unknown>) => {
      const made = await admin<AdminAnnouncement>("POST", "/announcements", {
        title,
        body: "Details.",
        ...extra,
      });
      assert.equal(made.status, 201, JSON.stringify(made.body));
      return made.body;
    };
    const publish = (a: AdminAnnouncement) =>
      admin<AdminAnnouncement>(
        "POST",
        `/announcements/${a.id}/actions/publish`,
        { expectedVersion: a.version },
      );
    const titles = async () =>
      (
        await h.request<PublicAnnouncementListResponse>(
          "GET",
          "/v1/content/announcements",
          null,
        )
      ).body.items.map((a) => a.title);

    const day = 86_400_000;
    const at = (offset: number) => new Date(Date.now() + offset).toISOString();
    const draft = await make("Draft", {});
    const current = await make("Current", {});
    const future = await make("Future", { publishAt: at(day) });
    const expired = await make("Expired", {
      publishAt: at(-2 * day),
      expiresAt: at(-day),
    });
    for (const a of [current, future, expired]) {
      assert.equal((await publish(a)).status, 200);
    }
    assert.deepEqual(await titles(), ["Current"]);
    for (const hidden of [draft, future, expired]) {
      const reply = await h.request(
        "GET",
        `/v1/content/announcements/${hidden.slug}`,
        null,
      );
      assert.equal(reply.status, 404, hidden.title);
    }

    const corrected = await admin<AdminAnnouncement>(
      "PATCH",
      `/announcements/${current.id}`,
      { expectedVersion: 2, title: "Current, corrected" },
    );
    assert.equal(corrected.body.slug, current.slug);
    const stale = await admin("PATCH", `/announcements/${current.id}`, {
      expectedVersion: 2,
      title: "Stale",
    });
    assert.equal(stale.code, "VERSION_CONFLICT");

    await admin("POST", `/announcements/${current.id}/actions/archive`, {
      expectedVersion: 3,
    });
    assert.deepEqual(await titles(), []);
    const badWindow = await admin("POST", "/announcements", {
      title: "Backwards",
      publishAt: at(day),
      expiresAt: at(-day),
    });
    assert.equal(badWindow.status, 400);
  });
});
