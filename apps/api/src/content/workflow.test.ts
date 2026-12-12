import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MessageStatus } from "@repo/types";
import {
  allowedActions,
  canEdit,
  transitionFor,
  type WorkflowFacts,
} from "./workflow.js";

const base: WorkflowFacts = {
  status: "DRAFT",
  isAuthor: false,
  canSubmit: false,
  canEditOwn: false,
  canReview: false,
  canPublish: false,
  isEditor: false,
  hasLive: false,
};
const author = { ...base, isAuthor: true, canSubmit: true, canEditOwn: true };
const pastor = {
  ...base,
  canReview: true,
  canPublish: true,
  isEditor: true,
};

describe("workflow table", () => {
  it("offers an author submit only on drafts and changes-requested", () => {
    for (const status of [
      "DRAFT",
      "CHANGES_REQUESTED",
      "SUBMITTED",
      "APPROVED",
      "PUBLISHED",
      "UNPUBLISHED",
      "ARCHIVED",
    ] as MessageStatus[]) {
      const submit = transitionFor("submit", { ...author, status });
      assert.equal(
        submit !== null,
        status === "DRAFT" || status === "CHANGES_REQUESTED",
        status,
      );
    }
  });

  it("only reviewers act on SUBMITTED, only publishers publish", () => {
    assert.deepEqual(allowedActions({ ...pastor, status: "SUBMITTED" }), [
      "requestChanges",
      "approve",
      "archive",
    ]);
    assert.deepEqual(allowedActions({ ...pastor, status: "APPROVED" }), [
      "publish",
      "archive",
    ]);
    assert.deepEqual(allowedActions({ ...author, status: "APPROVED" }), []);
  });

  it("unpublish needs something live; restore needs ARCHIVED", () => {
    assert.equal(
      transitionFor("unpublish", { ...pastor, status: "DRAFT" }),
      null,
    );
    assert.deepEqual(
      transitionFor("unpublish", { ...pastor, status: "DRAFT", hasLive: true }),
      { to: null },
    );
    assert.deepEqual(
      transitionFor("unpublish", {
        ...pastor,
        status: "PUBLISHED",
        hasLive: true,
      }),
      { to: "UNPUBLISHED" },
    );
    assert.deepEqual(
      transitionFor("restore", { ...pastor, status: "ARCHIVED" }),
      {
        to: "DRAFT",
      },
    );
  });

  it("editing is closed during review and after archive", () => {
    for (const status of ["SUBMITTED", "ARCHIVED"] as MessageStatus[]) {
      assert.equal(canEdit({ ...author, status }), false);
      assert.equal(canEdit({ ...pastor, status }), false);
    }
    assert.equal(canEdit({ ...author, status: "PUBLISHED" }), true);
    assert.equal(canEdit({ ...base, isAuthor: true, status: "DRAFT" }), false);
    assert.equal(canEdit({ ...pastor, status: "DRAFT" }), true);
  });
});
