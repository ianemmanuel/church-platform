import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
  createHarness,
  databaseSkip,
  type Harness,
} from "../test-support/harness.js";

describe("request body limits", { skip: databaseSkip }, () => {
  let h: Harness;
  before(async () => {
    h = await createHarness();
  });
  after(async () => {
    await h.close();
  });

  const big = (kb: number) => ({ title: "x".repeat(kb * 1024) });

  it("does not parse privileged bodies for unauthenticated callers", async () => {
    // Were these parsed first, the answers would be 413 or 400, not 401.
    for (const path of ["/plans", "/announcements", "/content/messages"]) {
      const reply = await h.request(
        "POST",
        `/v1/admin${path}`,
        null,
        big(2500),
      );
      assert.equal(reply.status, 401, path);
    }
    const forged = await h.request(
      "POST",
      "/v1/admin/plans",
      "not-a-token",
      big(2500),
    );
    assert.equal(forged.status, 401);
  });

  it("keeps each limit for authenticated callers", async () => {
    const token = h.adminToken(await h.superAdmin());
    const post = (path: string, kb: number) =>
      h.request("POST", `/v1/admin${path}`, token, big(kb));
    // Within the limit: parsed, then refused by validation.
    assert.equal((await post("/plans", 1500)).status, 400);
    assert.equal((await post("/announcements", 600)).status, 400);
    assert.equal((await post("/plans", 2500)).status, 413);
    assert.equal((await post("/announcements", 800)).status, 413);
    assert.equal((await post("/users/none/status", 200)).status, 413);
  });

  it("keeps the small limit everywhere else", async () => {
    const reply = await h.request("PATCH", "/v1/public/me", null, big(200));
    assert.equal(reply.status, 413);
  });
});
