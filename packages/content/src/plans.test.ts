import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cleanLine, cleanText } from "./fields.js";
import { nextPlanDay, planActions, planTransition } from "./plans.js";

describe("reading plan rules", () => {
  it("follows the publication workflow", () => {
    assert.deepEqual(planActions("DRAFT"), ["publish", "archive"]);
    assert.deepEqual(planActions("PUBLISHED"), ["unpublish", "archive"]);
    assert.deepEqual(planActions("UNPUBLISHED"), ["publish", "archive"]);
    assert.deepEqual(planActions("ARCHIVED"), []);
    assert.equal(planTransition("ARCHIVED", "publish"), null);
  });

  it("resumes at the first unfinished day", () => {
    assert.equal(nextPlanDay(3, []), 1);
    assert.equal(nextPlanDay(3, [1, 3]), 2);
    assert.equal(nextPlanDay(2, [2, 1]), null);
  });
});

describe("plain text fields", () => {
  it("rejects control and bidirectional characters and bounds length", () => {
    const line = { label: "Title", min: 1, max: 5 };
    assert.deepEqual(cleanLine("  a  b ", line), { ok: true, value: "a b" });
    for (const bad of ["", "abcdef", "a\nb", "a\u0000", "a‮b", 3]) {
      assert.equal(cleanLine(bad, line).ok, false, String(bad));
    }
    assert.deepEqual(cleanText(" a\r\nb ", { label: "Text", max: 10 }), {
      ok: true,
      value: "a\nb",
    });
  });
});
