/**
 * Phase 5 member layer: real app, real token verification, real PostgreSQL.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { ExternalIdentityStatus, IdentityDomain, UserStatus } from "@repo/db";
import { appointPastor } from "../pastor/pastor-appointments.js";
import {
  createHarness,
  databaseSkip,
  type Harness,
} from "../test-support/harness.js";
import { memberWrite } from "./write.js";
import { resolveMember } from "./principal.js";

let h: Harness;

describe("member authorization", { skip: databaseSkip }, () => {
  before(async () => {
    h = await createHarness();
  });
  after(async () => {
    await h.close();
  });

  const me = (token: string | null) => h.request("GET", "/v1/public/me", token);

  it("accepts an active public member", async () => {
    const m = await h.member("Ada");
    const r = await me(h.memberToken(m));
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { displayName: null, firstName: "Ada" });
    assert.equal(r.headers.get("cache-control"), "no-store");
  });

  it("rejects anonymous, invalid and privileged tokens with 401", async () => {
    const staff = await h.account("Staff");
    for (const token of [null, "a.b.c", h.adminToken(staff)]) {
      assert.equal((await me(token)).status, 401);
    }
  });

  it("reports an unsynchronised identity distinctly", async () => {
    const r = await me(h.memberToken({ subject: "user_not_there" }));
    assert.equal(r.status, 403);
    assert.equal(r.code, "NOT_SYNCED");
  });

  it("refuses suspended, banned, deleted and deactivated members", async () => {
    for (const options of [
      { userStatus: UserStatus.SUSPENDED },
      { userStatus: UserStatus.DEACTIVATED },
      { identityStatus: ExternalIdentityStatus.BANNED },
      { identityStatus: ExternalIdentityStatus.DELETED },
    ]) {
      const m = await h.member("Gone", options);
      const r = await me(h.memberToken(m));
      assert.equal(r.status, 403, JSON.stringify(options));
      assert.equal(r.code, "ACCOUNT_INACTIVE");
    }
  });

  it("never treats a privileged identity as a member", async () => {
    const staff = await h.account("Staff");
    const resolution = await resolveMember(h.db, {
      issuer: h.adminIssuer,
      subject: staff.subject,
    });
    assert.equal(resolution.kind, "wrong_domain");
  });

  it("lets users.manage suspend and reactivate a public member", async () => {
    const owner = await h.superAdmin();
    const m = await h.member("Sam");
    const set = (status: string) =>
      h.request(
        "POST",
        `/v1/admin/users/${m.userId}/status`,
        h.adminToken(owner),
        {
          status,
        },
      );
    assert.equal((await set("SUSPENDED")).status, 200);
    assert.equal((await me(h.memberToken(m))).status, 403);
    assert.equal((await set("ACTIVE")).status, 200);
    assert.equal((await me(h.memberToken(m))).status, 200);
  });

  it("does not let a Pastor suspend members", async () => {
    const pastor = await h.account("Pastor");
    await appointPastor(h.db, { userId: pastor.userId, replaceActive: true });
    const m = await h.member("Kim");
    const r = await h.request(
      "POST",
      `/v1/admin/users/${m.userId}/status`,
      h.adminToken(pastor),
      { status: "SUSPENDED" },
    );
    assert.equal(r.status, 403);
  });

  it("refuses a write once the account has been deleted, even with a live token", async () => {
    const m = await h.member("Rae");
    const member = {
      userId: m.userId,
      issuer: h.publicIssuer,
      subject: m.subject,
    };
    await h.deleteMember(m);
    await assert.rejects(
      memberWrite(h.db, member, () => Promise.resolve("wrote")),
      /cannot be used/,
    );
    const user = await h.db.user.findUniqueOrThrow({ where: { id: m.userId } });
    assert.equal(user.firstName, null);
    assert.equal(user.domain, IdentityDomain.PUBLIC);
  });
});
