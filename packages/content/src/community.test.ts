import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  announcementActions,
  announcementTransition,
  validateDisplayName,
} from "./community.js";

describe("display names", () => {
  it("accepts ordinary names, including initials", () => {
    for (const name of ["Ann", "J.Smith", "Mary  Jane", "Adminah"]) {
      assert.equal(validateDisplayName(name).ok, true, name);
    }
  });

  it("rejects links, reserved words and bad lengths", () => {
    for (const name of [
      "a",
      "x".repeat(51),
      "Pastor John",
      "the-admin",
      "Moderator",
      "visit spam.com",
      "http://x",
      "two\nlines",
    ]) {
      assert.equal(validateDisplayName(name).ok, false, name);
    }
  });
});

describe("announcement workflow", () => {
  it("publishes a draft once and archives for good", () => {
    assert.deepEqual(announcementActions("DRAFT"), ["publish", "archive"]);
    assert.deepEqual(announcementActions("PUBLISHED"), ["archive"]);
    assert.equal(announcementTransition("ARCHIVED", "publish"), null);
  });
});
