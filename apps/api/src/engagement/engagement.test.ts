import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import type { AnalyticsResponse } from "@repo/types";
import {
  createHarness,
  databaseSkip,
  type Harness,
} from "../test-support/harness.js";
import type { TestAccount } from "../test-support/privileged-accounts.js";
import { cleanupEngagement, createEngagementService } from "./engagement.js";

describe("engagement analytics", { skip: databaseSkip }, () => {
  let h: Harness;
  let staff: TestAccount;
  let slug: string;

  before(async () => {
    h = await createHarness();
    staff = await h.pastor([
      "analytics.view",
      "plans.manage",
      "content.submit",
      "content.review",
      "content.publish",
    ]);
    slug = await sermon("Counted");
  });
  after(async () => {
    await h.close();
  });

  async function sermon(title: string, publish = true): Promise<string> {
    const token = h.adminToken(staff);
    const base = "/v1/admin/content/messages";
    type Reply = { id: string; slug: string; version: number };
    const made = await h.request<Reply>("POST", base, token, {
      title,
      excerpt: "e",
      body: "Body text.",
      scripture: [{ book: "ROM", chapter: 8 }],
    });
    let version = made.body.version;
    for (const action of publish ? ["submit", "approve", "publish"] : []) {
      const moved = await h.request<Reply>(
        "POST",
        `${base}/${made.body.id}/actions/${action}`,
        token,
        { expectedVersion: version },
      );
      version = moved.body.version;
    }
    return made.body.slug;
  }

  const record = (target: string, body: unknown) =>
    h.request("POST", `/v1/content/messages/${target}/engagement`, null, body);

  const report = (query = "") =>
    h.request<AnalyticsResponse>(
      "GET",
      `/v1/admin/analytics${query}`,
      h.adminToken(staff),
    );

  it("counts each visitor once per sermon, kind and day", async () => {
    const [first, second] = [randomUUID(), randomUUID()];
    await Promise.all(
      [1, 2, 3, 4, 5].map(() =>
        record(slug, { kind: "VIEW", visitorId: first }),
      ),
    );
    await record(slug, { kind: "VIEW", visitorId: second });
    await record(slug, { kind: "READ", visitorId: first });
    await record(slug, { kind: "READ", visitorId: first });

    const { body, status } = await report("?days=7");
    assert.equal(status, 200);
    assert.equal(body.totals.views, 2);
    assert.equal(body.totals.reads, 1);
    assert.equal(body.daily.length, 7);
    assert.deepEqual(body.topSermons, [
      { slug, title: "Counted", coverUrl: null, views: 2, reads: 1 },
    ]);
  });

  it("stores no visitor identifier and nothing about accounts", async () => {
    const visitorId = randomUUID();
    await record(slug, { kind: "VIEW", visitorId });
    const rows = await h.db.engagementDedup.findMany();
    assert.ok(rows.every((r) => !r.visitorHash.includes(visitorId)));
    assert.ok(!h.logs().includes(visitorId));
    assert.deepEqual(Object.keys(rows[0]!).sort(), [
      "day",
      "kind",
      "messageId",
      "visitorHash",
    ]);
  });

  it("counts the same visitor again on a new day", async () => {
    const visitorId = randomUUID();
    const tomorrow = () => new Date(Date.now() + 86_400_000);
    const before = await h.db.engagementDedup.count();
    await createEngagementService(h.db).record(slug, {
      kind: "VIEW",
      visitorId,
    });
    await createEngagementService(h.db, { now: tomorrow }).record(slug, {
      kind: "VIEW",
      visitorId,
    });
    assert.equal(await h.db.engagementDedup.count(), before + 2);
  });

  it("records nothing for unknown, unpublished or malformed input", async () => {
    const draft = await sermon("Draft only", false);
    const visitorId = randomUUID();
    const counted = await h.db.engagementDedup.count();
    for (const target of [draft, "no-such-sermon"]) {
      const reply = await record(target, { kind: "VIEW", visitorId });
      assert.equal(reply.status, 404);
    }
    for (const body of [
      { kind: "VIEW" },
      { kind: "SHARE", visitorId },
      { kind: "VIEW", visitorId: "me" },
      { kind: "VIEW", visitorId, count: 100 },
    ]) {
      assert.equal((await record(slug, body)).status, 400);
    }
    assert.equal(await h.db.engagementDedup.count(), counted);
  });

  it("requires analytics.view", async () => {
    const outsider = await h.contributor();
    const reply = await h.request(
      "GET",
      "/v1/admin/analytics",
      h.adminToken(outsider),
    );
    assert.equal(reply.status, 403);
    assert.equal((await report("?days=8")).status, 400);
  });

  it("derives plan figures without naming members", async () => {
    const token = h.adminToken(staff);
    const made = await h.request<{ id: string; slug: string; version: number }>(
      "POST",
      "/v1/admin/plans",
      token,
      {
        title: "One day",
        description: "d",
        days: [{ references: [{ book: "JHN", chapter: 1 }] }],
      },
    );
    await h.request(
      "POST",
      `/v1/admin/plans/${made.body.id}/actions/publish`,
      token,
      { expectedVersion: made.body.version },
    );
    const reader = await h.member("Reader");
    const path = `/v1/public/plans/${made.body.slug}`;
    await h.request("PUT", `${path}/enrollment`, h.memberToken(reader));
    await h.request("PUT", `${path}/days/1/completion`, h.memberToken(reader));

    const { body } = await report();
    assert.equal(body.totals.planEnrollments, 1);
    assert.equal(body.totals.planCompletions, 1);
    assert.ok(!JSON.stringify(body).includes(reader.userId));
    assert.ok(!JSON.stringify(body).includes("Reader"));
  });

  it("cleans up old dedup rows but keeps the counters", async () => {
    const counters = await h.db.engagementDaily.count();
    const removed = await cleanupEngagement(
      h.db,
      new Date(Date.now() + 5 * 86_400_000),
    );
    assert.ok(removed > 0);
    assert.equal(await h.db.engagementDedup.count(), 0);
    assert.equal(await h.db.engagementDaily.count(), counters);
    assert.equal(await cleanupEngagement(h.db), 0);
  });

  it("does not let one visitor's sermons be joined", async () => {
    const visitorId = randomUUID();
    const first = await sermon("Joined one");
    const second = await sermon("Joined two");
    for (const slug of [first, second, first]) {
      await record(slug, { kind: "VIEW", visitorId });
    }
    const rows = await h.db.engagementDedup.findMany({
      where: { message: { slug: { in: [first, second] } } },
    });
    assert.equal(rows.length, 2, "one row per sermon, repeats ignored");
    assert.notEqual(rows[0]?.visitorHash, rows[1]?.visitorHash);
  });
});
