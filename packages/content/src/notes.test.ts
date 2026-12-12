import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { normalizeTags } from "./notes.js";

describe("note tags", () => {
  it("normalises, deduplicates and bounds tags", () => {
    assert.deepEqual(normalizeTags([" Grace ", "grace", "", "New  life"]), {
      ok: true,
      tags: ["grace", "new life"],
    });
    assert.equal(normalizeTags("grace").ok, false);
    assert.equal(normalizeTags(["x".repeat(31)]).ok, false);
    assert.equal(
      normalizeTags(Array.from({ length: 11 }, (_, i) => `t${i}`)).ok,
      false,
    );
  });
});
