import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BIBLE_BOOKS } from "./bible.js";
import {
  formatScriptureQuery,
  parseScriptureQuery,
  referencesFromQuery,
} from "./reference-parser.js";

const label = (input: string) => {
  const query = parseScriptureQuery(input);
  return query === null ? null : formatScriptureQuery(query);
};

describe("Scripture reference parser", () => {
  it("reads common spellings", () => {
    for (const [input, expected] of [
      ["Romans 8:28", "Romans 8:28"],
      ["Rom 8:28", "Romans 8:28"],
      ["rom. 8 : 28", "Romans 8:28"],
      ["ROM8:28", "Romans 8:28"],
      ["John 3", "John 3"],
      ["Genesis 1:1-5", "Genesis 1:1–5"],
      ["Gen 1–3", "Genesis 1–3"],
      ["1 Cor 13", "1 Corinthians 13"],
      ["1cor 13", "1 Corinthians 13"],
      ["II Timothy 2:15", "2 Timothy 2:15"],
      ["Ps 23", "Psalms 23"],
      ["Song of Songs 2", "Song of Solomon 2"],
      ["Isaiah 53", "Isaiah 53"],
      ["Jude 5", "Jude 1:5"],
      ["Jude 1", "Jude 1"],
    ] as const) {
      assert.equal(label(input), expected, input);
    }
  });

  it("reads every catalogued book by its full name", () => {
    for (const book of BIBLE_BOOKS) {
      assert.equal(parseScriptureQuery(`${book.name} 1`)?.book, book.id);
    }
  });

  it("rejects what is not a reference", () => {
    for (const input of [
      "grace",
      "Romans",
      "Hezekiah 3",
      "Romans 17",
      "Romans 0",
      "Romans 8:0",
      "Romans 8:200",
      "Romans 8:28-3",
      "Romans 8:28-9:2",
      "Genesis 3-1",
      "4 John 1",
      "chapter 8",
      "",
    ]) {
      assert.equal(parseScriptureQuery(input), null, input);
    }
    assert.equal(parseScriptureQuery(42), null);
  });

  it("expands a chapter range into one reference per chapter", () => {
    const query = parseScriptureQuery("Gen 1-3");
    assert.ok(query);
    assert.deepEqual(
      referencesFromQuery(query).map((r) => r.chapter),
      [1, 2, 3],
    );
  });
});
