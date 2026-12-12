import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { account, render, serve } from "./dom";

const note = {
  id: "n1",
  title: "Private to the first member",
  body: "Their words",
  tags: ["their-tag"],
  scripture: [],
  sermon: null,
  plan: null,
  version: 1,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
};
const list = {
  items: [{ ...note, excerpt: note.body }],
  tags: note.tags,
  page: 1,
  pageSize: 20,
  total: 1,
};

const { NoteView } = await import("@/components/note-view");
const { NoteList } = await import("@/components/note-list");

describe("switching accounts in one tab", () => {
  for (const [name, element, reply] of [
    ["a note", () => <NoteView id="n1" />, note],
    ["the note list", () => <NoteList initial={{}} />, list],
  ] as const) {
    it(`never shows the previous member ${name}`, async () => {
      account.userId = "user_1";
      serve(() => reply);
      const page = await render(element());
      assert.match(page.text(), /Private to the first member/);

      // The next member's request never answers: nothing old may remain.
      globalThis.fetch = () => new Promise<Response>(() => {});
      account.userId = "user_2";
      await page.rerender(element());
      assert.doesNotMatch(page.text(), /Private to the first|Their words/);
      assert.equal(page.all("option[value=their-tag]").length, 0);
      assert.match(page.text(), /Loading/);
      await page.unmount();
    });
  }
});
