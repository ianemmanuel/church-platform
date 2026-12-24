/**
 * Who belongs in the administration app. Real Express app and PostgreSQL
 * (isolated schema).
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { UserStatus } from "@repo/db";
import type { MeResponse } from "@repo/types";
import {
  createHarness,
  databaseSkip,
  type Harness,
} from "../test-support/harness.js";
import type { TestAccount } from "../test-support/privileged-accounts.js";

describe("admin app access", { skip: databaseSkip }, () => {
  let h: Harness;

  before(async () => {
    h = await createHarness();
  });
  after(async () => {
    await h.close();
  });

  const accessOf = async (who: { subject: string }) => {
    const r = await h.request<MeResponse>(
      "GET",
      "/v1/admin/me",
      h.adminToken(who),
    );
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r.body.access;
  };

  it("gives a synchronised but uninvited account nothing", async () => {
    const who = await h.account("Uninvited");
    assert.equal(await accessOf(who), "NONE");
    for (const path of ["/v1/admin/users", "/v1/admin/content/messages"]) {
      const r = await h.request("GET", path, h.adminToken(who));
      assert.equal(r.status, 403, path);
    }
  });

  it("waits for an account the webhook has not created", async () => {
    assert.equal(await accessOf({ subject: "user_not_synced" }), "SETTING_UP");
  });

  it("waits while a claimed invitation is being confirmed", async () => {
    const who = await h.account("Invitee");
    const identity = await h.db.externalIdentity.findUniqueOrThrow({
      where: { userId: who.userId },
    });
    const invitation = await h.db.invitation.create({
      data: {
        purpose: "CONTRIBUTOR",
        email: "invitee@example.test",
        status: "PENDING",
        outstandingKey: "CONTRIBUTOR:invitee@example.test",
        claimedIdentityId: identity.id,
        claimedAt: new Date(),
      },
    });
    assert.equal(await accessOf(who), "SETTING_UP");
    await h.db.invitation.update({
      where: { id: invitation.id },
      data: { status: "REVOKED", outstandingKey: null },
    });
    assert.equal(await accessOf(who), "NONE");
  });

  it("admits every provisioned role, including a suspended one", async () => {
    const people: TestAccount[] = [
      await h.superAdmin(),
      await h.contributor([]),
      await h.pastor([]),
    ];
    for (const who of people) assert.equal(await accessOf(who), "GRANTED");
    for (const who of people) {
      await h.db.user.update({
        where: { id: who.userId },
        data: { status: UserStatus.SUSPENDED },
      });
      assert.equal(await accessOf(who), "GRANTED");
    }
  });

  it("closes again when a contributor is removed", async () => {
    const who = await h.contributor();
    await h.db.contributorMembership.updateMany({
      where: { userId: who.userId },
      data: { status: "REMOVED", currentUserId: null, removedAt: new Date() },
    });
    assert.equal(await accessOf(who), "NONE");
  });
});
