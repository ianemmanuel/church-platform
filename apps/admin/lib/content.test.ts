import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MessageDetail } from "@repo/types";
import { contentErrorMessage } from "./content-messages";
import { applyFormat } from "./markdown-toolbar";
import {
  emptyForm,
  fromDetail,
  isDirty,
  parseTopicInput,
  toFields,
  validateForm,
} from "./message-form";

describe("message form", () => {
  it("round-trips the API shape and detects unsaved changes", () => {
    const detail = {
      title: "T",
      excerpt: "E",
      body: "B",
      coverAlt: null,
      coverMediaId: null,
      scripture: [{ book: "ROM", chapter: 8, verseStart: 28, verseEnd: null }],
      topics: [{ slug: "grace", name: "Grace" }],
    } as unknown as MessageDetail;
    const state = fromDetail(detail);
    assert.deepEqual(toFields(state).scripture, [
      { book: "ROM", chapter: 8, verseStart: 28, verseEnd: null },
    ]);
    assert.equal(toFields(state).coverAlt, null);
    assert.equal(isDirty(state, fromDetail(detail)), false);
    assert.equal(isDirty({ ...state, title: "T2" }, state), true);
  });

  it("explains invalid titles, references and topics before saving", () => {
    assert.ok(validateForm(emptyForm()).title);
    const bad = {
      ...emptyForm(),
      title: "x",
      scripture: [{ book: "ROM", chapter: "99", verseStart: "", verseEnd: "" }],
      topics: ["a", "b", "c", "d", "e", "f"],
    };
    const errors = validateForm(bad);
    assert.match(errors.scripture ?? "", /Reference 1/);
    assert.ok(errors.topics);
    assert.deepEqual(validateForm({ ...emptyForm(), title: "Fine" }), {});
  });

  it("parses comma separated topics without duplicates", () => {
    assert.deepEqual(parseTopicInput(" Grace, faith ,GRACE,, "), [
      "Grace",
      "faith",
    ]);
  });
});

describe("markdown toolbar", () => {
  it("wraps the selection or inserts a placeholder", () => {
    assert.deepEqual(applyFormat("a word b", 2, 6, "bold"), {
      text: "a **word** b",
      selectionStart: 4,
      selectionEnd: 8,
    });
    assert.equal(applyFormat("", 0, 0, "italic").text, "*italic text*");
  });

  it("prefixes every selected line", () => {
    const edit = applyFormat("one\ntwo\nthree", 0, 7, "numbered");
    assert.equal(edit.text, "1. one\n2. two\nthree");
    assert.equal(applyFormat("x", 0, 1, "heading").text, "## x");
    assert.equal(applyFormat("a\nb", 2, 3, "quote").text, "a\n> b");
  });

  it("inserts a link with the URL selected", () => {
    const edit = applyFormat("see here", 4, 8, "link");
    assert.equal(edit.text, "see [here](https://)");
    assert.equal(
      edit.text.slice(edit.selectionStart, edit.selectionEnd),
      "https://",
    );
  });
});

describe("error messages", () => {
  it("maps known codes and hides everything else", () => {
    assert.match(contentErrorMessage("VERSION_CONFLICT"), /Someone else/);
    assert.equal(
      contentErrorMessage("PRISMA P2002 secret detail"),
      "Something went wrong. Nothing was changed.",
    );
    assert.equal(
      contentErrorMessage("__proto__"),
      "Something went wrong. Nothing was changed.",
    );
  });
});
