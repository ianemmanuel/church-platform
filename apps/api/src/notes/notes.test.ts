import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { StudyNote, StudyNoteListResponse } from "@repo/types";
import {
  createHarness,
  databaseSkip,
  type Harness,
} from "../test-support/harness.js";
import type { TestAccount } from "../test-support/privileged-accounts.js";

const SECRET = "my-private-reflection";

describe("private study notes", { skip: databaseSkip }, () => {
  let h: Harness;
  let alice: TestAccount;
  let bob: TestAccount;
  let pastor: TestAccount;

  before(async () => {
    h = await createHarness();
    alice = await h.member("Alice");
    bob = await h.member("Bob");
    pastor = await h.pastor(["plans.manage"]);
  });
  after(async () => {
    await h.close();
  });

  const call = <T = StudyNote>(
    who: TestAccount,
    method: string,
    path: string,
    body?: unknown,
  ) =>
    h.request<T>(method, `/v1/public/notes${path}`, h.memberToken(who), body);

  async function create(who: TestAccount, body: Record<string, unknown>) {
    const reply = await call(who, "POST", "", { title: "Note", ...body });
    assert.equal(reply.status, 201, JSON.stringify(reply.body));
    return reply.body;
  }

  async function publishedPlan(title: string) {
    const admin = h.adminToken(pastor);
    const made = await h.request<{ id: string; slug: string; version: number }>(
      "POST",
      "/v1/admin/plans",
      admin,
      {
        title,
        description: "d",
        days: [{ references: [{ book: "JHN", chapter: 1 }] }],
      },
    );
    await h.request(
      "POST",
      `/v1/admin/plans/${made.body.id}/actions/publish`,
      admin,
      { expectedVersion: made.body.version },
    );
    return made.body;
  }

  it("creates, reads, edits and deletes a note", async () => {
    const note = await create(alice, {
      title: "  Romans  eight ",
      body: SECRET,
      tags: ["Grace", "grace"],
      scripture: [{ book: "ROM", chapter: 8, verseStart: 28 }],
    });
    assert.equal(note.title, "Romans eight");
    assert.deepEqual(note.tags, ["grace"]);
    assert.equal(note.version, 1);

    const read = await call(alice, "GET", `/${note.id}`);
    assert.equal(read.body.body, SECRET);
    assert.equal(read.headers.get("cache-control"), "no-store");

    const edited = await call(alice, "PATCH", `/${note.id}`, {
      expectedVersion: 1,
      body: "changed",
      scripture: [],
    });
    assert.equal(edited.body.version, 2);
    assert.deepEqual(edited.body.scripture, []);
    assert.equal(edited.body.title, "Romans eight");

    assert.equal((await call(alice, "DELETE", `/${note.id}`)).status, 200);
    assert.equal((await call(alice, "GET", `/${note.id}`)).status, 404);
  });

  it("shows nothing of one member's notes to another", async () => {
    const note = await create(alice, { body: SECRET, tags: ["alice-tag"] });
    for (const [method, body] of [
      ["GET", undefined],
      ["PATCH", { expectedVersion: 1, title: "Taken" }],
      ["DELETE", undefined],
    ] as const) {
      const reply = await call(bob, method, `/${note.id}`, body);
      assert.equal(reply.status, 404, method);
    }
    const list = await call<StudyNoteListResponse>(bob, "GET", "");
    assert.equal(list.body.total, 0);
    assert.deepEqual(list.body.tags, []);
    assert.equal((await call(alice, "GET", `/${note.id}`)).body.title, "Note");

    const injected = await call(bob, "POST", "", {
      title: "x",
      userId: alice.userId,
    });
    assert.equal(injected.status, 400);
  });

  it("gives staff no way in", async () => {
    const note = await create(alice, {});
    const owner = await h.superAdmin();
    const token = h.adminToken(owner);
    for (const path of [`/v1/public/notes/${note.id}`, "/v1/public/notes"]) {
      assert.equal((await h.request("GET", path, token)).status, 401);
    }
    assert.equal(
      (await h.request("GET", "/v1/admin/notes", token)).status,
      404,
    );
    assert.equal(
      (await h.request("GET", "/v1/public/notes", null)).status,
      401,
    );
  });

  it("never logs note text", () => {
    assert.ok(!h.logs().includes(SECRET));
  });

  it("validates input", async () => {
    for (const body of [
      { title: "" },
      { title: "x".repeat(201) },
      { title: "ok", body: "x".repeat(20_001) },
      { title: "ok", tags: ["x".repeat(31)] },
      { title: "ok", scripture: [{ book: "ROM", chapter: 99 }] },
    ]) {
      assert.equal((await call(alice, "POST", "", body)).status, 400);
    }
  });

  it("applies only one of two edits made from the same version", async () => {
    const note = await create(alice, {});
    const replies = await Promise.all(
      ["one", "two"].map((title) =>
        call(alice, "PATCH", `/${note.id}`, { expectedVersion: 1, title }),
      ),
    );
    assert.deepEqual(replies.map((r) => r.status).sort(), [200, 409]);
  });

  it("searches and filters only the member's own notes", async () => {
    const eve = await h.member("Eve");
    const plan = await publishedPlan("Gospel");
    await create(eve, { title: "Shepherd", tags: ["psalms"] });
    await create(eve, {
      title: "Light",
      body: "100% hope",
      scripture: [{ book: "JHN", chapter: 1 }],
      planSlug: plan.slug,
      planDay: 1,
    });
    const find = async (query: string) =>
      (await call<StudyNoteListResponse>(eve, "GET", query)).body;

    assert.equal((await find("")).total, 2);
    assert.deepEqual((await find("")).tags, ["psalms"]);
    for (const query of [
      "?q=hope",
      "?q=100%25",
      "?book=JHN",
      `?plan=${plan.slug}`,
    ]) {
      const found = await find(query);
      assert.deepEqual(
        found.items.map((n) => n.title),
        ["Light"],
        query,
      );
    }
    assert.equal((await find("?tag=Psalms")).items[0]?.title, "Shepherd");
    assert.equal((await find("?q=%25%25")).total, 0);
  });

  it("links only content the member can see, and hides it afterwards", async () => {
    const plan = await publishedPlan("Linked");
    const bad = await call(alice, "POST", "", {
      title: "x",
      planSlug: "no-such-plan",
    });
    assert.equal(bad.code, "NOT_AVAILABLE");
    const noDay = await call(alice, "POST", "", {
      title: "x",
      planSlug: plan.slug,
      planDay: 2,
    });
    assert.equal(noDay.code, "NOT_AVAILABLE");

    const note = await create(alice, { planSlug: plan.slug, planDay: 1 });
    assert.deepEqual(note.plan, {
      available: true,
      slug: plan.slug,
      title: "Linked",
      day: 1,
    });
    await h.db.readingPlan.update({
      where: { id: plan.id },
      data: { status: "UNPUBLISHED" },
    });
    const hidden = await call(alice, "GET", `/${note.id}`);
    assert.deepEqual(hidden.body.plan, { available: false });
    // An unchanged link survives an edit; it can also be removed.
    const kept = await call(alice, "PATCH", `/${note.id}`, {
      expectedVersion: 1,
      title: "Still linked",
    });
    assert.deepEqual(kept.body.plan, { available: false });
    const removed = await call(alice, "PATCH", `/${note.id}`, {
      expectedVersion: 2,
      planSlug: null,
    });
    assert.equal(removed.body.plan, null);
  });

  it("deletes every note with the account, even against a racing write", async () => {
    const carol = await h.member("Carol");
    await create(carol, {
      body: SECRET,
      scripture: [{ book: "ROM", chapter: 8 }],
    });
    await Promise.all([
      call(carol, "POST", "", { title: "Racing" }),
      h.deleteMember(carol),
    ]);
    assert.equal(
      await h.db.studyNote.count({ where: { userId: carol.userId } }),
      0,
    );
    assert.equal((await call(carol, "GET", "")).status, 403);
  });
});
