import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { gateFor } from "./access";

describe("admin access gate", () => {
  const me = (access: "GRANTED" | "SETTING_UP" | "NONE") =>
    gateFor({ ok: true, data: { access } });

  it("opens only for a provisioned account", () => {
    assert.equal(me("GRANTED"), "open");
    assert.equal(me("SETTING_UP"), "setting-up");
    assert.equal(me("NONE"), "denied");
  });

  it("stays closed when the API cannot say", () => {
    for (const status of [0, 401, 403, 429, 500]) {
      assert.equal(gateFor({ ok: false, status, code: "X" }), "unknown");
    }
  });
});
