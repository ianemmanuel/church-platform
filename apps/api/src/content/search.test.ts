/**
 * Discovery: publication through the real editorial workflow, then the public
 * search endpoint; plus the reference backfill on pre-existing revisions.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { MessageDetail, PublicMessageListResponse } from "@repo/types";
import {
  createHarness,
  databaseSkip,
  type Harness,
} from "../test-support/harness.js";
import { createIsolatedDatabase } from "../test-support/isolated-database.js";
import type { TestAccount } from "../test-support/privileged-accounts.js";

let h: Harness;
let staff: TestAccount;

const ADMIN = "/v1/admin/content";

async function send(
  method: string,
  path: string,
  body: unknown,
): Promise<MessageDetail> {
  const r = await h.request<MessageDetail>(
    method,
    `${ADMIN}${path}`,
    h.adminToken(staff),
    body,
  );
  assert.ok(r.status < 300, JSON.stringify(r.body));
  return r.body;
}

const act = (m: MessageDetail, action: string) =>
  send("POST", `/messages/${m.id}/actions/${action}`, {
    expectedVersion: m.version,
  });

async function publish(fields: Record<string, unknown>) {
  let m = await send("POST", "/messages", {
    excerpt: "A short summary.",
    body: "Body text.",
    ...fields,
  });
  for (const action of ["submit", "approve", "publish"]) {
    m = await act(m, action);
  }
  return m;
}

async function search(query: string): Promise<PublicMessageListResponse> {
  const r = await h.request<PublicMessageListResponse>(
    "GET",
    `/v1/content/messages${query}`,
    null,
  );
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
}
const titles = async (query: string) =>
  (await search(query)).items.map((i) => i.title);

const ref = (
  book: string,
  chapter: number,
  verseStart: number | null = null,
  verseEnd: number | null = null,
) => ({ book, chapter, verseStart, verseEnd });

describe("sermon discovery", { skip: databaseSkip }, () => {
  let first: MessageDetail;

  before(async () => {
    h = await createHarness();
    staff = await h.superAdmin();
    first = await publish({
      title: "Righteousness by faith",
      scripture: [ref("ROM", 8, 28, 30)],
      topics: ["Grace"],
    });
    await publish({
      title: "The good shepherd",
      body: "The shepherd forgives and restores faith.",
      scripture: [ref("JHN", 10), ref("PSA", 23)],
      topics: ["Comfort"],
    });
    await publish({
      title: "Beginnings",
      scripture: [ref("GEN", 1, 1, 5)],
      topics: ["Grace"],
    });
  });
  after(async () => {
    await h.close();
  });

  it("ranks a title match above a body match", async () => {
    assert.deepEqual(await titles("?q=faith"), [
      "Righteousness by faith",
      "The good shepherd",
    ]);
  });

  it("stems words and still finds partial words in titles", async () => {
    assert.deepEqual(await titles("?q=forgiving"), ["The good shepherd"]);
    assert.deepEqual(await titles("?q=righteous"), ["Righteousness by faith"]);
  });

  it("tolerates hostile search text", async () => {
    for (const q of [
      "'); DROP TABLE messages;--",
      "%_\\",
      '"unclosed',
      "&|!",
    ]) {
      assert.deepEqual(await titles(`?q=${encodeURIComponent(q)}`), [], q);
    }
    assert.equal((await search("")).total, 3);
  });

  it("searches by verse, chapter and chapter range with overlap", async () => {
    const q = (text: string) => titles(`?q=${encodeURIComponent(text)}`);
    for (const hit of ["Rom 8:28", "Romans 8:30", "Rom 8", "Romans 8:1-29"]) {
      assert.deepEqual(await q(hit), ["Righteousness by faith"], hit);
    }
    assert.deepEqual(await q("Romans 8:31"), []);
    assert.deepEqual(await q("Romans 9"), []);
    assert.deepEqual(await q("John 10:11"), ["The good shepherd"]);
    assert.deepEqual(await q("Gen 1-3"), ["Beginnings"]);
    assert.equal((await search("?q=ps%2023")).reference, "Psalms 23");
  });

  it("combines filters and validates them", async () => {
    assert.deepEqual(await titles("?topic=grace&book=GEN"), ["Beginnings"]);
    assert.deepEqual(await titles("?book=ROM&chapter=8&verse=29"), [
      "Righteousness by faith",
    ]);
    assert.deepEqual(await titles("?book=ROM&chapter=7"), []);
    for (const bad of ["?chapter=3", "?book=ROM&verse=2", "?sort=random"]) {
      const r = await h.request("GET", `/v1/content/messages${bad}`, null);
      assert.equal(r.status, 400, bad);
    }
  });

  it("sorts and pages in a stable order, past the end included", async () => {
    const newest = await titles("?sort=newest");
    assert.deepEqual(await titles("?sort=oldest"), [...newest].reverse());
    await h.db.message.updateMany({
      data: { firstPublishedAt: new Date("2026-01-01T00:00:00Z") },
    });
    const pages = await Promise.all(
      [1, 2, 3].map((n) => titles(`?pageSize=1&page=${n}`)),
    );
    assert.equal(new Set(pages.flat()).size, 3);
    const beyond = await search("?page=50");
    assert.deepEqual([beyond.items.length, beyond.total], [0, 3]);
  });

  it("matches only the live revision and keeps its place when republished", async () => {
    await h.db.message.update({
      where: { id: first.id },
      data: { firstPublishedAt: new Date("2020-01-01T00:00:00Z") },
    });
    const current = await send("GET", `/messages/${first.id}`, undefined);
    let m = await send("PATCH", `/messages/${first.id}`, {
      expectedVersion: current.version,
      title: "Justified freely",
      scripture: [ref("ROM", 3, 24)],
    });
    // Unapproved edits are invisible.
    assert.deepEqual(await titles("?q=justified"), []);
    for (const action of ["submit", "approve", "publish"]) {
      m = await act(m, action);
    }
    assert.deepEqual(await titles("?q=justified"), ["Justified freely"]);
    assert.deepEqual(await titles("?q=righteousness"), []);
    assert.deepEqual(await titles("?q=Rom%208%3A28"), []);
    const all = (await search("")).items;
    assert.equal(all.at(-1)?.title, "Justified freely");
    assert.equal(all.at(-1)?.publishedAt, "2020-01-01T00:00:00.000Z");

    await act(m, "unpublish");
    assert.deepEqual(await titles("?q=justified"), []);
  });

  it("refuses control characters instead of failing", async () => {
    for (const path of [
      "/v1/content/messages?q=a%00b",
      "/v1/content/messages?q=%1b",
      "/v1/content/messages?topic=%00",
      "/v1/content/messages/a%00b",
      "/v1/content/announcements/a%00b",
    ]) {
      const reply = await h.request("GET", path, null);
      assert.equal(reply.status, 400, path);
      assert.equal(reply.code, "INVALID_REQUEST", path);
    }
    const member = await h.member("Nul");
    const notes = await h.request(
      "GET",
      "/v1/public/notes?q=a%00b",
      h.memberToken(member),
    );
    assert.equal(notes.status, 400);
    const ordinary = await h.request(
      "GET",
      "/v1/content/messages?q=a%20b%0Ac%09",
      null,
    );
    assert.equal(ordinary.status, 200);
  });
});

describe("reference backfill", { skip: databaseSkip }, () => {
  it("indexes revisions published before the migration, unchanged", async () => {
    const isolated = await createIsolatedDatabase(
      process.env["DATABASE_URL"] as string,
      { before: "20261212210000_phase5_discovery" },
    );
    try {
      const { db } = isolated;
      // Written with SQL: the current client expects the newer columns.
      await db.$executeRawUnsafe(`
        INSERT INTO users (id, domain, updated_at)
          VALUES ('00000000-0000-7000-8000-000000000001', 'ADMIN', now());
        INSERT INTO messages (id, slug, title, author_id, updated_at)
          VALUES ('00000000-0000-7000-8000-000000000002', 'old', 'Old sermon',
                  '00000000-0000-7000-8000-000000000001', now());
        INSERT INTO message_revisions (id, message_id, number, title, excerpt,
            body, reading_minutes, scripture, scripture_books, topics,
            topic_slugs, author_name, author_id, approved_by_id, approved_at,
            published_by_id, published_at)
          VALUES ('00000000-0000-7000-8000-000000000003',
            '00000000-0000-7000-8000-000000000002', 1, 'Old sermon', 'x',
            'Mercy endures.', 1,
            '[{"book":"PSA","chapter":136,"verseStart":1,"verseEnd":3},
              {"book":"JHN","chapter":3,"verseStart":null,"verseEnd":null}]',
            ARRAY['PSA','JHN'], '[]', ARRAY[]::text[], 'A',
            '00000000-0000-7000-8000-000000000001',
            '00000000-0000-7000-8000-000000000001', now(),
            '00000000-0000-7000-8000-000000000001', now());
      `);
      await isolated.applyRemainingMigrations();
      assert.deepEqual(
        await db.messageRevisionReference.findMany({
          orderBy: { position: "asc" },
          select: {
            position: true,
            book: true,
            chapter: true,
            verseStart: true,
            verseEnd: true,
          },
        }),
        [
          {
            position: 0,
            book: "PSA",
            chapter: 136,
            verseStart: 1,
            verseEnd: 3,
          },
          {
            position: 1,
            book: "JHN",
            chapter: 3,
            verseStart: null,
            verseEnd: null,
          },
        ],
      );
      const found = await db.$queryRaw<unknown[]>`
        SELECT 1 FROM message_revisions
        WHERE search_vector @@ websearch_to_tsquery('english', 'mercy')`;
      assert.equal(found.length, 1);
    } finally {
      await isolated.drop();
    }
  });
});
