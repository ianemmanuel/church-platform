import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { OFFICIAL_NAME_MAX, validateOfficialName } from "./official-name.js";

const check = (firstName: unknown, lastName: unknown) =>
  validateOfficialName({ firstName, lastName });

describe("official names", () => {
  it("accepts real names and tidies spaces", () => {
    assert.deepEqual(check("  Mary   Anne ", "O\u2019Brien-Njoroge"), {
      ok: true,
      value: { firstName: "Mary Anne", lastName: "O\u2019Brien-Njoroge" },
    });
    assert.equal(check("J.", "Müller").ok, true);
    assert.equal(check("约翰", "王").ok, true);
  });

  it("requires both names, with visible letters", () => {
    for (const bad of ["", "   ", "\u200b", "123", "a@b.co", "<b>", null, 7]) {
      assert.equal(check(bad, "Doe").ok, false, String(bad));
      assert.equal(check("Jane", bad).ok, false, String(bad));
    }
    assert.equal(check("Jane\nDoe", "Doe").ok, false);
    assert.equal(check("x".repeat(OFFICIAL_NAME_MAX), "Doe").ok, true);
    assert.equal(check("x".repeat(OFFICIAL_NAME_MAX + 1), "Doe").ok, false);
  });
});
