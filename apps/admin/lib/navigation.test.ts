import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { feedbackFor } from "./feedback";
import { visibleSections } from "./navigation";

describe("administration navigation (presentation only)", () => {
  it("shows sections from the API-reported permissions", () => {
    assert.deepEqual(
      visibleSections([]).map((s) => s.href),
      ["/"],
    );
    assert.deepEqual(
      visibleSections(["contributors.view", "content.submit"]).map(
        (s) => s.href,
      ),
      ["/", "/content", "/contributors"],
    );
    assert.deepEqual(
      visibleSections([
        "pastor.appoint",
        "users.view",
        "contributors.view",
      ]).map((s) => s.href),
      ["/", "/pastor", "/contributors", "/users"],
    );
  });
});

describe("content navigation", () => {
  it("shows Messages to any content permission, and only then", () => {
    for (const key of [
      "content.submit",
      "content.edit_own",
      "content.review",
      "content.publish",
    ] as const) {
      assert.deepEqual(
        visibleSections([key]).map((s) => s.href),
        ["/", "/content"],
        key,
      );
    }
    // edit_assigned grants nothing, so it opens nothing.
    assert.deepEqual(
      visibleSections(["content.edit_assigned"]).map((s) => s.href),
      ["/"],
    );
  });
});

describe("discipleship navigation", () => {
  it("shows each new section only to its own permission", () => {
    assert.deepEqual(
      visibleSections(["plans.manage"]).map((s) => s.href),
      ["/", "/plans"],
    );
    assert.deepEqual(
      visibleSections(["comments.moderate", "announcements.manage"]).map(
        (s) => s.href,
      ),
      ["/", "/announcements", "/comments"],
    );
    assert.deepEqual(
      visibleSections(["analytics.view"]).map((s) => s.href),
      ["/", "/analytics"],
    );
  });
});

describe("action feedback", () => {
  it("renders only known notices and code-shaped errors, never URL text", () => {
    assert.equal(feedbackFor({ notice: "permissions-saved" })?.kind, "notice");
    assert.equal(feedbackFor({ notice: "<script>alert(1)</script>" }), null);
    assert.equal(feedbackFor({ error: "free text from a link" }), null);
    assert.deepEqual(feedbackFor({ error: "FORBIDDEN" }), {
      kind: "error",
      text: "You do not have permission for this action.",
    });
    assert.match(
      feedbackFor({ error: "SOMETHING_NEW" })?.text ?? "",
      /SOMETHING_NEW/,
    );
  });
});
