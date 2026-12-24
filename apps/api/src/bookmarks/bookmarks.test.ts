/**
 * Saved sermons: real Express app, real token verification and PostgreSQL
 * (isolated schema). Publishing goes through the admin API.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { UserStatus } from "@repo/db";
import type {
  BookmarkListResponse,
  BookmarkStatus,
  MessageDetail,
} from "@repo/types";
import {
  createHarness,
  databaseSkip,
  type Harness,
} from "../test-support/harness.js";
import type { TestAccount } from "../test-support/privileged-accounts.js";

describe("sermon bookmarks", { skip: databaseSkip }, () => {
  let h: Harness;
  let pastor: TestAccount;

  const admin = async (method: string, path: string, body?: unknown) => {
    const r = await h.request<MessageDetail>(
      method,
      `/v1/admin/content/messages${path}`,
      h.adminToken(pastor),
      body,
    );
    assert.ok(r.status < 300, JSON.stringify(r.body));
    return r.body;
  };
  const act = (message: MessageDetail, action: string) =>
    admin("POST", `/${message.id}/actions/${action}`, {
      expectedVersion: message.version,
    });
  const draft = (title: string) =>
    admin("POST", "", {
      title,
      excerpt: "A short summary.",
      body: "A body.",
      scripture: [
        { book: "ROM", chapter: 8, verseStart: null, verseEnd: null },
      ],
    });
  const release = async (message: MessageDetail) =>
    act(await act(await act(message, "submit"), "approve"), "publish");
  const sermon = async (title: string) => release(await draft(title));

  const call = <T = BookmarkStatus>(
    who: TestAccount | null,
    method: string,
    path: string,
  ) =>
    h.request<T>(
      method,
      `/v1/public/bookmarks${path}`,
      who === null ? null : h.memberToken(who),
    );
  const list = async (who: TestAccount, query = "") => {
    const r = await call<BookmarkListResponse>(who, "GET", query);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r.body;
  };
  const slugs = async (who: TestAccount) =>
    (await list(who)).items.map((i) => i.slug);
  const rows = (who: TestAccount) =>
    h.db.sermonBookmark.count({ where: { userId: who.userId } });

  before(async () => {
    h = await createHarness();
    pastor = await h.pastor([
      "content.submit",
      "content.review",
      "content.publish",
    ]);
  });
  after(async () => {
    await h.close();
  });

  it("saves, reports, lists and removes, repeatably", async () => {
    const m = await h.member("Ada");
    const s = await sermon("Saved once");
    assert.equal((await call(m, "GET", `/${s.slug}`)).body.bookmarked, false);
    for (let i = 0; i < 2; i += 1) {
      const saved = await call(m, "PUT", `/${s.slug}`);
      assert.equal(saved.status, 200, JSON.stringify(saved.body));
      assert.equal(saved.body.bookmarked, true);
      assert.equal(saved.headers.get("cache-control"), "no-store");
    }
    assert.equal(await rows(m), 1);
    assert.equal((await call(m, "GET", `/${s.slug}`)).body.bookmarked, true);
    const page = await list(m);
    assert.equal(page.total, 1);
    assert.equal(page.items[0]?.slug, s.slug);
    assert.equal(page.items[0]?.title, "Saved once");
    for (let i = 0; i < 2; i += 1) {
      const removed = await call(m, "DELETE", `/${s.slug}`);
      assert.equal(removed.status, 200);
      assert.equal(removed.body.bookmarked, false);
    }
    assert.deepEqual(await slugs(m), []);
  });

  it("keeps one row under simultaneous saves", async () => {
    const m = await h.member("Bo");
    const s = await sermon("Saved at once");
    const replies = await Promise.all(
      Array.from({ length: 8 }, () => call(m, "PUT", `/${s.slug}`)),
    );
    assert.deepEqual(
      replies.map((r) => r.status),
      Array<number>(8).fill(200),
    );
    assert.equal(await rows(m), 1);
  });

  it("keeps each member's bookmarks to themselves", async () => {
    const a = await h.member("Ann");
    const b = await h.member("Ben");
    const s = await sermon("Private to Ann");
    await call(a, "PUT", `/${s.slug}`);
    assert.equal((await call(b, "GET", `/${s.slug}`)).body.bookmarked, false);
    assert.deepEqual(await slugs(b), []);
    assert.equal((await call(b, "DELETE", `/${s.slug}`)).status, 200);
    assert.equal(await rows(a), 1);
    // No way to name another owner.
    const r = await call(b, "GET", `?userId=${a.userId}`);
    assert.equal(r.status, 400);
  });

  it("refuses anonymous and privileged tokens", async () => {
    const s = await sermon("Members only");
    for (const [method, path] of [
      ["GET", ""],
      ["GET", `/${s.slug}`],
      ["PUT", `/${s.slug}`],
      ["DELETE", `/${s.slug}`],
    ] as const) {
      for (const token of [null, h.adminToken(pastor)]) {
        const r = await h.request(method, `/v1/public/bookmarks${path}`, token);
        assert.equal(r.status, 401, `${method} ${path}`);
      }
    }
  });

  it("locks out suspended members and gives bookmarks back", async () => {
    const m = await h.member("Sue");
    const s = await sermon("Kept while suspended");
    await call(m, "PUT", `/${s.slug}`);
    const set = (status: UserStatus) =>
      h.db.user.update({ where: { id: m.userId }, data: { status } });
    await set(UserStatus.SUSPENDED);
    for (const [method, path] of [
      ["GET", ""],
      ["GET", `/${s.slug}`],
      ["PUT", `/${s.slug}`],
      ["DELETE", `/${s.slug}`],
    ] as const) {
      const r = await call(m, method, path);
      assert.equal(r.status, 403, `${method} ${path}`);
    }
    assert.equal(await rows(m), 1);
    await set(UserStatus.ACTIVE);
    assert.deepEqual(await slugs(m), [s.slug]);
  });

  it("deletes bookmarks with the account, and only that account's", async () => {
    const gone = await h.member("Del");
    const stays = await h.member("Sta");
    const s = await sermon("Outlives an account");
    await call(gone, "PUT", `/${s.slug}`);
    await call(stays, "PUT", `/${s.slug}`);
    await h.deleteMember(gone);
    assert.equal(await rows(gone), 0);
    assert.equal(await rows(stays), 1);
    assert.equal((await call(gone, "PUT", `/${s.slug}`)).status, 403);
    assert.equal(await rows(gone), 0);
  });

  it("gives drafts and missing sermons the same refusal", async () => {
    const m = await h.member("Dot");
    const unpublished = await draft("Never published");
    const replies = [
      await call<{ error: { code: string; message: string } }>(
        m,
        "PUT",
        `/${unpublished.slug}`,
      ),
      await call<{ error: { code: string; message: string } }>(
        m,
        "PUT",
        "/no-such-sermon",
      ),
    ];
    assert.deepEqual(
      replies.map((r) => [r.status, r.body.error.code, r.body.error.message]),
      Array(2).fill([404, "NOT_FOUND", replies[0]?.body.error.message]),
    );
    assert.equal(await rows(m), 0);
  });

  it("hides an unpublished sermon and restores it on republishing", async () => {
    const m = await h.member("Una");
    const s = await sermon("Comes and goes");
    await call(m, "PUT", `/${s.slug}`);
    const down = await act(s, "unpublish");
    assert.deepEqual(await list(m), {
      items: [],
      page: 1,
      pageSize: 12,
      total: 0,
    });
    assert.equal(await rows(m), 1);
    await act(down, "publish");
    assert.deepEqual(await slugs(m), [s.slug]);
    await act(await admin("GET", `/${s.id}`), "unpublish");
    assert.equal((await call(m, "DELETE", `/${s.slug}`)).status, 200);
    assert.equal(await rows(m), 0);
  });

  it("keeps listing the old revision while an edit is pending", async () => {
    const m = await h.member("Eve");
    const s = await sermon("Original title");
    await call(m, "PUT", `/${s.slug}`);
    const edited = await admin("PATCH", `/${s.id}`, {
      expectedVersion: s.version,
      title: "Unapproved title",
    });
    assert.equal(edited.status, "DRAFT");
    const page = await list(m);
    assert.deepEqual(
      page.items.map((i) => i.title),
      ["Original title"],
    );
  });

  it("pages newest first with a stable tie-break and a size limit", async () => {
    const m = await h.member("Pat");
    const saved: MessageDetail[] = [];
    for (const title of ["Page one", "Page two", "Page three"]) {
      const s = await sermon(title);
      await call(m, "PUT", `/${s.slug}`);
      saved.push(s);
    }
    const [first, second, third] = saved;
    assert.ok(first && second && third);
    // Two share a timestamp: the sermon id decides, the same way every time.
    const stamp = (id: string, createdAt: Date) =>
      h.db.sermonBookmark.update({
        where: { userId_messageId: { userId: m.userId, messageId: id } },
        data: { createdAt },
      });
    await stamp(first.id, new Date("2026-01-01T00:00:00Z"));
    await stamp(second.id, new Date("2026-01-01T00:00:00Z"));
    await stamp(third.id, new Date("2026-02-01T00:00:00Z"));
    const tied = [first, second].sort((x, y) => (x.id < y.id ? 1 : -1));
    const expected = [third, ...tied].map((s) => s.slug);

    const one = await list(m, "?pageSize=2");
    const two = await list(m, "?pageSize=2&page=2");
    assert.equal(one.total, 3);
    assert.deepEqual(
      [...one.items, ...two.items].map((i) => i.slug),
      expected,
    );
    for (const query of [
      "?pageSize=31",
      "?pageSize=0",
      "?page=0",
      "?sort=oldest",
    ]) {
      assert.equal((await call(m, "GET", query)).status, 400, query);
    }
    assert.equal((await call(m, "GET", "?pageSize=30")).status, 200);
  });
});
