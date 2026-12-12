import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
  createHarness,
  databaseSkip,
  type Harness,
} from "../test-support/harness.js";

describe("concurrent creation with one title", { skip: databaseSkip }, () => {
  let h: Harness;
  before(async () => {
    h = await createHarness();
  });
  after(async () => {
    await h.close();
  });

  for (const path of ["/plans", "/announcements"]) {
    it(`answers a conflict, never a server error: ${path}`, async () => {
      const token = h.adminToken(
        await h.pastor(["plans.manage", "announcements.manage"]),
      );
      const replies = [];
      // A race is not guaranteed on any one round.
      for (let round = 0; round < 5; round += 1) {
        replies.push(
          ...(await Promise.all(
            [1, 2, 3, 4].map(() =>
              h.request("POST", `/v1/admin${path}`, token, {
                title: `Same title ${round}`,
              }),
            ),
          )),
        );
      }
      for (const reply of replies) {
        assert.ok(
          reply.status === 201 || reply.code === "TITLE_CONFLICT",
          `${reply.status} ${reply.code}`,
        );
      }
      assert.ok(replies.some((r) => r.code === "TITLE_CONFLICT"));
      assert.ok(replies.filter((r) => r.status === 201).length >= 5);
    });
  }
});
