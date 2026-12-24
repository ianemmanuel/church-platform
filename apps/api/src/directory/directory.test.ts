/**
 * The member directory: real Express app, real token verification and
 * PostgreSQL (isolated schema).
 */
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { ExternalIdentityStatus, UserStatus } from "@repo/db";
import type {
  DirectoryEntry,
  DirectoryListResponse,
  DirectoryStatus,
} from "@repo/types";
import {
  createHarness,
  databaseSkip,
  type Harness,
} from "../test-support/harness.js";
import type { TestAccount } from "../test-support/privileged-accounts.js";

interface Failure {
  error: { code: string; message: string };
}

describe("member directory", { skip: databaseSkip }, () => {
  let h: Harness;

  before(async () => {
    h = await createHarness();
  });
  after(async () => {
    await h.close();
  });
  beforeEach(async () => {
    await h.db.directoryListing.deleteMany();
  });

  const call = <T = DirectoryStatus>(
    who: TestAccount | null,
    method: string,
    path = "",
    body?: unknown,
  ) =>
    h.request<T>(
      method,
      `/v1/public/directory${path}`,
      who === null ? null : h.memberToken(who),
      body,
    );
  const rename = async (who: TestAccount, displayName: string | null) => {
    const r = await h.request("PATCH", "/v1/public/me", h.memberToken(who), {
      displayName,
    });
    assert.ok(r.status < 300, JSON.stringify(r.body));
  };
  const named = async (displayName: string) => {
    const who = await h.member("Clerkfirst");
    await rename(who, displayName);
    return who;
  };
  const listed = async (displayName: string) => {
    const who = await named(displayName);
    const r = await call(who, "PUT", "/me");
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return who;
  };
  const search = async (who: TestAccount, query = "") => {
    const r = await call<DirectoryListResponse>(who, "GET", query);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r.body;
  };
  const names = async (who: TestAccount, query = "") =>
    (await search(who, query)).items.map((i) => i.displayName);
  const idOf = async (who: TestAccount) =>
    (
      await h.db.directoryListing.findUniqueOrThrow({
        where: { userId: who.userId },
      })
    ).publicId;

  it("hides a new member until they opt in", async () => {
    const viewer = await h.member("Viewer");
    const m = await named("Hidden Hana");
    assert.deepEqual((await call(m, "GET", "/me")).body, {
      listed: false,
      displayName: "Hidden Hana",
    });
    assert.deepEqual(await names(viewer), []);
  });

  it("opts in and out, repeatably, with a new id each time", async () => {
    const viewer = await h.member("Viewer");
    const m = await named("Ruth");
    for (let i = 0; i < 2; i += 1) {
      const r = await call(m, "PUT", "/me");
      assert.deepEqual(r.body, { listed: true, displayName: "Ruth" });
      assert.equal(r.headers.get("cache-control"), "no-store");
    }
    assert.equal(await h.db.directoryListing.count(), 1);
    const first = await idOf(m);
    assert.deepEqual(await names(viewer), ["Ruth"]);
    for (let i = 0; i < 2; i += 1) {
      const r = await call(m, "DELETE", "/me");
      assert.deepEqual(r.body, { listed: false, displayName: "Ruth" });
    }
    assert.deepEqual(await names(viewer), []);
    assert.equal((await call(viewer, "GET", `/${first}`)).status, 404);
    await call(m, "PUT", "/me");
    assert.notEqual(await idOf(m), first);
  });

  it("requires a name the member chose, not their Clerk first name", async () => {
    const m = await h.member("Clerkfirst");
    const r = await call<Failure>(m, "PUT", "/me");
    assert.equal(r.status, 409);
    assert.equal(r.body.error.code, "DISPLAY_NAME_REQUIRED");
    assert.equal(await h.db.directoryListing.count(), 0);
  });

  it("returns only a random id and the display name", async () => {
    const m = await listed("Only This");
    const id = await idOf(m);
    assert.notEqual(id, m.userId);
    const page = await search(m);
    assert.deepEqual(page, {
      items: [{ id, displayName: "Only This" }],
      page: 1,
      pageSize: 20,
      total: 1,
    });
    const one = await call<DirectoryEntry>(m, "GET", `/${id}`);
    assert.deepEqual(one.body, { id, displayName: "Only This" });
  });

  it("refuses anonymous and privileged tokens", async () => {
    const staff = await h.superAdmin();
    const id = await idOf(await listed("Lydia"));
    for (const [method, path] of [
      ["GET", ""],
      ["GET", "/me"],
      ["PUT", "/me"],
      ["DELETE", "/me"],
      ["GET", `/${id}`],
    ] as const) {
      for (const token of [null, h.adminToken(staff)]) {
        const r = await h.request(method, `/v1/public/directory${path}`, token);
        assert.equal(r.status, 401, `${method} ${path}`);
      }
    }
  });

  it("lets listed and unlisted members browse and open entries", async () => {
    const lister = await listed("Priscilla");
    const unlisted = await h.member("Quiet");
    for (const who of [lister, unlisted]) {
      assert.deepEqual(await names(who), ["Priscilla"]);
      const r = await call(who, "GET", `/${await idOf(lister)}`);
      assert.equal(r.status, 200);
    }
  });

  it("hides suspended and banned members and restores them", async () => {
    const viewer = await h.member("Viewer");
    const m = await listed("Aquila");
    const id = await idOf(m);
    const suspend = (status: UserStatus) =>
      h.db.user.update({ where: { id: m.userId }, data: { status } });
    const ban = (status: ExternalIdentityStatus) =>
      h.db.externalIdentity.update({
        where: { userId: m.userId },
        data: { status },
      });
    for (const [off, on] of [
      [() => suspend(UserStatus.SUSPENDED), () => suspend(UserStatus.ACTIVE)],
      [
        () => ban(ExternalIdentityStatus.BANNED),
        () => ban(ExternalIdentityStatus.ACTIVE),
      ],
    ] as const) {
      await off();
      assert.deepEqual(await names(viewer), []);
      assert.equal((await call(viewer, "GET", `/${id}`)).status, 404);
      for (const path of ["", "/me", `/${id}`]) {
        assert.equal((await call(m, "GET", path)).status, 403, path);
      }
      await on();
      assert.deepEqual(await names(viewer), ["Aquila"]);
    }
  });

  it("follows name changes and drops a listing with no name", async () => {
    const viewer = await h.member("Viewer");
    const m = await listed("Saul");
    const id = await idOf(m);
    await rename(m, "Paul");
    assert.deepEqual(await names(viewer), ["Paul"]);
    await rename(m, null);
    assert.equal(await h.db.directoryListing.count(), 0);
    assert.equal((await call(viewer, "GET", `/${id}`)).status, 404);
  });

  it("gives hidden, deleted and unknown entries one refusal", async () => {
    const viewer = await h.member("Viewer");
    const hidden = await listed("Hidden");
    const deleted = await listed("Deleted");
    const ids = [
      await idOf(hidden),
      await idOf(deleted),
      "00000000-0000-4000-8000-000000000000",
    ];
    await h.db.user.update({
      where: { id: hidden.userId },
      data: { status: UserStatus.SUSPENDED },
    });
    await h.deleteMember(deleted);
    assert.equal(
      await h.db.directoryListing.count({
        where: { userId: deleted.userId },
      }),
      0,
    );
    const replies = [];
    for (const id of ids) {
      const r = await call<Failure>(viewer, "GET", `/${id}`);
      replies.push([r.status, r.body.error.code, r.body.error.message]);
    }
    assert.equal(replies[0]?.[0], 404);
    assert.deepEqual(replies, Array(3).fill(replies[0]));
  });

  it("searches by name alone, ignoring case, with literal wildcards", async () => {
    const viewer = await h.member("Viewer");
    for (const name of ["Mary Magdalene", "Martha", "Jo_hn", "Per%cy"]) {
      await listed(name);
    }
    const find = (q: string) => names(viewer, `?q=${encodeURIComponent(q)}`);
    assert.deepEqual(await find("MAR"), ["Martha", "Mary Magdalene"]);
    assert.deepEqual(await find("dalen"), ["Mary Magdalene"]);
    assert.deepEqual(await find("_"), ["Jo_hn"]);
    assert.deepEqual(await find("%"), ["Per%cy"]);
    assert.deepEqual(await find("\\"), []);
    // Neither the Clerk first name nor the email address is searched.
    assert.deepEqual(await find("Clerkfirst"), []);
    assert.deepEqual(await find("@"), []);
    await find("searchsecret");
    assert.ok(!h.logs().includes("searchsecret"));
  });

  it("pages in a stable order and refuses unknown or large queries", async () => {
    const viewer = await h.member("Viewer");
    for (const name of ["Cara", "Anna", "Bela", "Anna"]) await listed(name);
    const one = await search(viewer, "?pageSize=3");
    const two = await search(viewer, "?pageSize=3&page=2");
    assert.equal(one.total, 4);
    const all = [...one.items, ...two.items];
    assert.deepEqual(
      all.map((i) => i.displayName),
      ["Anna", "Anna", "Bela", "Cara"],
    );
    assert.equal(new Set(all.map((i) => i.id)).size, 4);
    const [a, b] = all;
    assert.ok(a && b && a.id < b.id);
    for (const query of [
      "?pageSize=31",
      "?page=0",
      "?email=a",
      `?userId=${viewer.userId}`,
      `?q=${"x".repeat(51)}`,
    ]) {
      assert.equal((await call(viewer, "GET", query)).status, 400, query);
    }
  });
});

describe("member directory read limit", { skip: databaseSkip }, () => {
  let h: Harness;

  before(async () => {
    h = await createHarness({ directoryReadPerMinute: 3 });
  });
  after(async () => {
    await h.close();
  });

  it("limits each member's reads, not their own setting", async () => {
    const a = await h.member("Reader");
    const b = await h.member("Other");
    const read = (who: TestAccount, path = "") =>
      h.request("GET", `/v1/public/directory${path}`, h.memberToken(who));
    const unknown = "/00000000-0000-4000-8000-000000000000";
    assert.equal((await read(a)).status, 200);
    assert.equal((await read(a, unknown)).status, 404);
    assert.equal((await read(a)).status, 200);
    assert.equal((await read(a)).status, 429);
    assert.equal((await read(a, unknown)).status, 429);
    assert.equal((await read(a, "/me")).status, 200);
    assert.equal((await read(b)).status, 200);
  });
});
