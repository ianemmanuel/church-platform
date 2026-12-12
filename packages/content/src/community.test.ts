import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  announcementActions,
  announcementTransition,
  hasVisibleText,
  publicName,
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

describe("reserved and invisible names", () => {
  it("refuses titles however they are written", () => {
    for (const name of [
      "Pastor",
      "PASTOR",
      "PastorJohn",
      "pastorjohn",
      "PASTORJohn",
      "JohnPastor",
      "johnpastor",
      "Pastor_John",
      "Pastor1",
      "P a s t o r",
      "P.a.s.t.o.r",
      "Pas\u200btor",
      "Pa\u00adstor John",
      "\uff30astor",
      "P\u00e1stor",
      "AdminJohn",
      "Administratorjohn",
      "ChurchModerator",
    ]) {
      assert.equal(validateDisplayName(name).ok, false, name);
      assert.equal(publicName(name), null, name);
    }
  });

  it("keeps ordinary names", () => {
    for (const name of [
      "Ada",
      "Padmini",
      "Admiral",
      "Adminah",
      "Pastore",
      "Marco Pastorelli",
      "Modesta",
      "O'Brien",
      "Zo\u00eb",
      "\u674e",
    ]) {
      assert.equal(publicName(name), name, name);
    }
  });

  it("removes invisible characters and refuses names of nothing else", () => {
    const result = validateDisplayName("Ru\u200bth\ufeff");
    assert.deepEqual(result, { ok: true, value: "Ruth" });
    for (const blank of ["\u200b\u200b", "\u3164\u3164", "\u2800\u2800"]) {
      assert.equal(validateDisplayName(blank).ok, false);
      assert.equal(publicName(blank), null);
    }
    assert.equal(publicName(null), null);
  });

  it("knows invisible text from visible", () => {
    for (const blank of ["\u200b", " \u2060\n\t", "\u3164", "\u034f"]) {
      assert.equal(hasVisibleText(blank), false);
    }
    for (const text of ["a", "\u{1f64f}", "\u200bAmen"]) {
      assert.equal(hasVisibleText(text), true);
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
