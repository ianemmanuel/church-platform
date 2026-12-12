import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { AdminPlanDetail, MemberPlan } from "@repo/types";
import {
  createHarness,
  databaseSkip,
  type Harness,
} from "../test-support/harness.js";
import type { TestAccount } from "../test-support/privileged-accounts.js";

const ref = (book: string, chapter: number) => ({ book, chapter });
const threeDays = [
  { references: [ref("JHN", 1)], title: "Word" },
  { references: [ref("JHN", 2)] },
  { references: [ref("JHN", 3)], reflection: "Born again." },
];

describe("reading plans", { skip: databaseSkip }, () => {
  let h: Harness;
  let pastor: TestAccount;
  let alice: TestAccount;
  let bob: TestAccount;

  before(async () => {
    h = await createHarness();
    pastor = await h.pastor(["plans.manage"]);
    alice = await h.member("Alice");
    bob = await h.member("Bob");
  });
  after(async () => {
    await h.close();
  });

  const admin = <T = AdminPlanDetail>(
    method: string,
    path: string,
    body?: unknown,
  ) =>
    h.request<T>(method, `/v1/admin/plans${path}`, h.adminToken(pastor), body);

  const asMember = <T = MemberPlan>(
    who: TestAccount,
    method: string,
    path: string,
  ) => h.request<T>(method, `/v1/public/plans${path}`, h.memberToken(who));

  const visit = <T = Record<string, unknown>>(path: string) =>
    h.request<T>("GET", `/v1/content/plans${path}`, null);

  async function createPlan(title: string, days: unknown[] = threeDays) {
    const created = await admin("POST", "", {
      title,
      description: "Read John.",
      days,
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    return created.body;
  }

  async function act(plan: AdminPlanDetail, action: string) {
    const current = await admin("GET", `/${plan.id}`);
    return admin("POST", `/${plan.id}/actions/${action}`, {
      expectedVersion: current.body.version,
    });
  }

  async function publishedPlan(title: string) {
    const plan = await createPlan(title);
    assert.equal((await act(plan, "publish")).status, 200);
    return plan;
  }

  it("requires plans.manage on every staff route", async () => {
    const outsiders = [await h.contributor(), await h.account("Nobody")];
    for (const who of outsiders) {
      const reply = await h.request(
        "GET",
        "/v1/admin/plans",
        h.adminToken(who),
      );
      assert.equal(reply.status, 403);
    }
    const member = await h.request(
      "GET",
      "/v1/admin/plans",
      h.memberToken(alice),
    );
    assert.equal(member.status, 401);
  });

  it("shows only published plans to visitors", async () => {
    const plan = await createPlan("Hidden until published");
    assert.equal((await visit(`/${plan.slug}`)).status, 404);
    assert.equal(
      (await asMember(alice, "PUT", `/${plan.slug}/enrollment`)).status,
      404,
    );

    assert.equal((await act(plan, "publish")).status, 200);
    const shown = await visit<MemberPlan>(`/${plan.slug}`);
    assert.equal(shown.status, 200);
    assert.equal(shown.body.dayCount, 3);
    assert.equal(shown.body.referenceCount, 3);
    assert.ok(!JSON.stringify(shown.body).includes(plan.id));
  });

  it("refuses to publish an empty or incomplete plan", async () => {
    const empty = await createPlan("Empty", []);
    assert.equal((await act(empty, "publish")).code, "INCOMPLETE");
    const partial = await createPlan("Partial", [{ references: [] }]);
    assert.equal((await act(partial, "publish")).code, "INCOMPLETE");
  });

  it("enrolls once and keeps progress consistent under repetition", async () => {
    const { slug } = await publishedPlan("Progress");
    const starts = await Promise.all(
      [1, 2, 3, 4].map(() => asMember(alice, "PUT", `/${slug}/enrollment`)),
    );
    assert.deepEqual(
      starts.map((r) => r.status),
      [200, 200, 200, 200],
    );
    assert.equal(
      await h.db.readingPlanEnrollment.count({ where: { plan: { slug } } }),
      1,
    );

    const same = await Promise.all(
      [1, 2, 3].map(() => asMember(alice, "PUT", `/${slug}/days/1/completion`)),
    );
    assert.deepEqual(
      same.map((r) => r.status),
      [200, 200, 200],
    );
    await Promise.all(
      [2, 3].map((n) =>
        asMember(alice, "PUT", `/${slug}/days/${n}/completion`),
      ),
    );
    const done = (await asMember(alice, "GET", `/${slug}`)).body;
    assert.deepEqual(done.enrollment?.completedDays, [1, 2, 3]);
    assert.notEqual(done.enrollment?.completedAt, null);

    const undone = await asMember(
      alice,
      "DELETE",
      `/${slug}/days/2/completion`,
    );
    assert.equal(undone.body.enrollment?.completedAt, null);
    const again = await asMember(alice, "DELETE", `/${slug}/days/2/completion`);
    assert.deepEqual(again.body.enrollment?.completedDays, [1, 3]);

    const list = await asMember<{ items: { nextDay: number }[] }>(
      alice,
      "GET",
      "",
    );
    assert.equal(list.body.items[0]?.nextDay, 2);
    assert.equal(list.headers.get("cache-control"), "no-store");

    const restarted = await asMember(
      alice,
      "POST",
      `/${slug}/enrollment/restart`,
    );
    assert.deepEqual(restarted.body.enrollment?.completedDays, []);
  });

  it("keeps each member's progress to themselves", async () => {
    const { slug } = await publishedPlan("Private progress");
    await asMember(alice, "PUT", `/${slug}/enrollment`);
    await asMember(alice, "PUT", `/${slug}/days/1/completion`);

    const notYet = await asMember(bob, "PUT", `/${slug}/days/2/completion`);
    assert.equal(notYet.code, "NOT_ENROLLED");
    assert.equal(
      (await asMember(bob, "GET", `/${slug}`)).body.enrollment,
      null,
    );
    await asMember(bob, "DELETE", `/${slug}/enrollment`);
    assert.deepEqual(
      (await asMember(alice, "GET", `/${slug}`)).body.enrollment?.completedDays,
      [1],
    );
  });

  it("rejects days the plan does not have", async () => {
    const { slug } = await publishedPlan("Short");
    await asMember(alice, "PUT", `/${slug}/enrollment`);
    for (const day of ["4", "0", "x"]) {
      const reply = await asMember(
        alice,
        "PUT",
        `/${slug}/days/${day}/completion`,
      );
      assert.equal(reply.status, 404, day);
    }
  });

  it("keeps access for enrolled members after unpublish and archive", async () => {
    const plan = await publishedPlan("Retired");
    await asMember(alice, "PUT", `/${plan.slug}/enrollment`);

    for (const action of ["unpublish", "archive"]) {
      assert.equal((await act(plan, action)).status, 200);
      assert.equal((await visit(`/${plan.slug}`)).status, 404);
      assert.equal(
        (await asMember(bob, "PUT", `/${plan.slug}/enrollment`)).status,
        404,
      );
      assert.equal((await asMember(bob, "GET", `/${plan.slug}`)).status, 404);
      const kept = await asMember(
        alice,
        "PUT",
        `/${plan.slug}/days/1/completion`,
      );
      assert.equal(kept.status, 200);
      assert.equal(kept.body.isListed, false);
    }
    assert.equal((await act(plan, "publish")).code, "INVALID_TRANSITION");
  });

  it("freezes the days after publication but allows corrections", async () => {
    const plan = await publishedPlan("Frozen");
    await asMember(alice, "PUT", `/${plan.slug}/enrollment`);
    await asMember(alice, "PUT", `/${plan.slug}/days/1/completion`);
    const current = (await admin("GET", `/${plan.id}`)).body;
    assert.equal(current.structureFrozen, true);

    const shorter = await admin("PATCH", `/${plan.id}`, {
      expectedVersion: current.version,
      days: threeDays.slice(0, 2),
    });
    assert.equal(shorter.code, "STRUCTURE_FROZEN");

    const corrected = await admin("PATCH", `/${plan.id}`, {
      expectedVersion: current.version,
      title: "Frozen, corrected",
      days: [{ references: [ref("ROM", 8)] }, ...threeDays.slice(1)],
    });
    assert.equal(corrected.status, 200, JSON.stringify(corrected.body));
    assert.equal(corrected.body.slug, plan.slug);
    assert.equal(corrected.body.days[0]?.references[0]?.book, "ROM");
    const kept = await asMember(alice, "GET", `/${plan.slug}`);
    assert.deepEqual(kept.body.enrollment?.completedDays, [1]);

    const stale = await admin("PATCH", `/${plan.id}`, {
      expectedVersion: current.version,
      title: "Stale",
    });
    assert.equal(stale.code, "VERSION_CONFLICT");

    // PostgreSQL refuses it too.
    await assert.rejects(
      h.db.readingPlanDay.create({ data: { planId: plan.id, number: 4 } }),
    );
  });

  it("validates plan input and unknown fields", async () => {
    for (const days of [
      [{ references: [ref("XXX", 1)] }],
      [{ references: [], extra: 1 }],
      [{ references: [], sermonId: "nope" }],
    ]) {
      const reply = await admin("POST", "", { title: "Bad", days });
      assert.equal(reply.status, 400, JSON.stringify(days));
    }
    const sermon = await admin("POST", "", {
      title: "Unknown sermon",
      days: [
        { references: [], sermonId: "019364a0-0000-7000-8000-000000000000" },
      ],
    });
    assert.equal(sermon.code, "SERMON_NOT_AVAILABLE");
    const sneaky = await admin("POST", "", { title: "x", status: "PUBLISHED" });
    assert.equal(sneaky.status, 400);
  });

  it("removes progress when the member's account is deleted", async () => {
    const carol = await h.member("Carol");
    const { slug } = await publishedPlan("Leaving");
    await asMember(carol, "PUT", `/${slug}/enrollment`);
    await asMember(carol, "PUT", `/${slug}/days/1/completion`);
    await h.deleteMember(carol);

    assert.equal(
      await h.db.readingPlanEnrollment.count({
        where: { userId: carol.userId },
      }),
      0,
    );
    assert.equal(
      await h.db.readingPlanDayCompletion.count({
        where: { enrollment: { userId: carol.userId } },
      }),
      0,
    );
    const after = await asMember(carol, "PUT", `/${slug}/enrollment`);
    assert.equal(after.status, 403);
  });
});
