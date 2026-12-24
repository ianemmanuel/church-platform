/**
 * Sermon revision history: read-only, and visible to exactly those who may
 * see the sermon. Real Express app and PostgreSQL (isolated schema).
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type {
  MessageDetail,
  RevisionDetail,
  RevisionListResponse,
} from "@repo/types";
import {
  createHarness,
  databaseSkip,
  type Harness,
} from "../test-support/harness.js";
import type { TestAccount } from "../test-support/privileged-accounts.js";

describe(
  "revision history (isolated PostgreSQL, HTTP)",
  { skip: databaseSkip },
  () => {
    let h: Harness;
    let pastor: TestAccount;
    let author: TestAccount;
    let id: string;

    const admin = <T = Record<string, unknown>>(
      who: TestAccount,
      method: string,
      path: string,
      body?: unknown,
    ) =>
      h.request<T>(
        method,
        `/v1/admin/content/messages${path}`,
        h.adminToken(who),
        body,
      );

    const act = async (
      who: TestAccount,
      message: MessageDetail,
      action: string,
    ) => {
      const r = await admin<MessageDetail>(
        who,
        "POST",
        `/${message.id}/actions/${action}`,
        { expectedVersion: message.version },
      );
      assert.equal(r.status, 200, JSON.stringify(r.body));
      return r.body;
    };

    before(async () => {
      h = await createHarness();
      pastor = await h.pastor([
        "content.submit",
        "content.review",
        "content.publish",
      ]);
      author = await h.contributor();
      const created = await admin<MessageDetail>(author, "POST", "", {
        title: "First title",
        excerpt: "A short summary.",
        body: "First body.",
        scripture: [
          { book: "ROM", chapter: 8, verseStart: null, verseEnd: null },
        ],
      });
      assert.equal(created.status, 201, JSON.stringify(created.body));
      id = created.body.id;
      let message = await act(author, created.body, "submit");
      message = await act(pastor, message, "approve");
      message = await act(pastor, message, "publish");
      const edited = await admin<MessageDetail>(pastor, "PATCH", `/${id}`, {
        expectedVersion: message.version,
        title: "Second title",
        body: "Second body.",
      });
      assert.equal(edited.status, 200, JSON.stringify(edited.body));
      message = await act(author, edited.body, "submit");
      message = await act(pastor, message, "approve");
      await act(pastor, message, "publish");
    });
    after(async () => {
      await h.close();
    });

    it("lists revisions newest first and marks the live one", async () => {
      for (const who of [author, pastor]) {
        const r = await admin<RevisionListResponse>(
          who,
          "GET",
          `/${id}/revisions`,
        );
        assert.equal(r.status, 200, JSON.stringify(r.body));
        assert.deepEqual(
          r.body.items.map((i) => [i.number, i.title, i.isLive]),
          [
            [2, "Second title", true],
            [1, "First title", false],
          ],
        );
        assert.ok(r.body.items[0]?.publishedByName);
      }
    });

    it("returns a historical revision exactly as published", async () => {
      const r = await admin<RevisionDetail>(
        author,
        "GET",
        `/${id}/revisions/1`,
      );
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.equal(r.body.body, "First body.");
      assert.equal(r.body.currentTitle, "Second title");
      assert.equal(r.body.scripture[0]?.book, "ROM");
      assert.equal(r.headers.get("cache-control"), "no-store");
    });

    it("hides another author's history and unknown numbers", async () => {
      const other = await h.contributor();
      for (const path of [`/${id}/revisions`, `/${id}/revisions/1`]) {
        assert.equal((await admin(other, "GET", path)).status, 404, path);
      }
      const nobody = await h.account("No permissions");
      assert.equal(
        (await admin(nobody, "GET", `/${id}/revisions`)).status,
        403,
      );
      for (const bad of ["3", "0", "abc"]) {
        const r = await admin(pastor, "GET", `/${id}/revisions/${bad}`);
        assert.equal(r.status, 404, bad);
      }
    });

    it("offers no way to change history", async () => {
      for (const method of ["PATCH", "PUT", "DELETE", "POST"]) {
        const r = await admin(pastor, method, `/${id}/revisions/1`, {});
        assert.equal(r.status, 404, method);
      }
    });
  },
);
