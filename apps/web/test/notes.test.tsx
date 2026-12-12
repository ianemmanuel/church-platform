import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { apiFailure, calls, render, serve } from "./dom";

const stored = {
  id: "n1",
  title: "First title",
  body: "First body",
  tags: ["grace"],
  scripture: [],
  sermon: null,
  plan: null,
  version: 1,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
};

const { NoteView } = await import("@/components/note-view");
const { NoteForm } = await import("@/components/note-form");
const { NoteList } = await import("@/components/note-list");

describe("editing a note that changed elsewhere", () => {
  async function conflicted() {
    let server = { ...stored };
    serve((call) => {
      if (call.method !== "PATCH") return server;
      return call.body?.["expectedVersion"] === server.version
        ? { ...server, ...call.body, version: server.version + 1 }
        : apiFailure(409, "VERSION_CONFLICT");
    });
    const page = await render(<NoteView id="n1" />);
    await page.click("Edit");
    await page.type("Note", "My unsaved words");
    server = { ...stored, body: "Written on my phone", version: 2 };
    await page.submit("Title");
    return page;
  }
  const saves = () => calls.filter((c) => c.method === "PATCH");

  it("keeps the draft while showing the latest version", async () => {
    const page = await conflicted();
    assert.equal(page.field("Note").value, "My unsaved words");
    await page.click("Show the latest version");
    assert.match(page.text(), /Written on my phone/);
    assert.equal(page.field("Note").value, "My unsaved words");
    assert.equal(saves().length, 1, "nothing was saved on its own");
    await page.unmount();
  });

  it("overwrites only after the member says so", async () => {
    const page = await conflicted();
    await page.click("Show the latest version");
    await page.click("Keep my text (saving will replace this version)");
    assert.doesNotMatch(page.text(), /Show the latest version/);
    assert.equal(saves().length, 1);
    await page.submit("Title");
    assert.equal(saves()[1]?.body?.["expectedVersion"], 2);
    assert.equal(saves()[1]?.body?.["body"], "My unsaved words");
    await page.unmount();
  });

  it("replaces the draft only after the member says so", async () => {
    const page = await conflicted();
    await page.click("Show the latest version");
    await page.click("Discard my changes and use this version");
    assert.doesNotMatch(page.text(), /Show the latest version/);
    assert.equal(page.field("Note").value, "Written on my phone");
    assert.equal(page.warnsOnLeave(), false);
    await page.unmount();
  });
});

describe("saving a note", () => {
  it("cannot be typed into while the save is running", async () => {
    serve(() => stored);
    const answer = globalThis.fetch;
    let release = () => {};
    const held = new Promise<void>((done) => (release = done));
    globalThis.fetch = async (...args) => {
      await held;
      return answer(...args);
    };
    const page = await render(<NoteForm note={stored} onSaved={() => {}} />);
    await page.type("Title", "Changed");
    await page.submit("Title");
    assert.equal(page.field("Note").matches(":disabled"), true);
    release();
    await page.settle();
    assert.equal(page.field("Note").matches(":disabled"), false);
    await page.unmount();
  });
});

describe("unsaved note warning", () => {
  it("warns only while something differs from what is saved", async () => {
    serve(() => stored);
    const page = await render(<NoteForm note={stored} onSaved={() => {}} />);
    assert.equal(page.warnsOnLeave(), false);
    await page.type("Title", "Changed");
    assert.equal(page.warnsOnLeave(), true);
    await page.type("Title", "First title");
    assert.equal(page.warnsOnLeave(), false);
    await page.unmount();
  });

  it("does not warn for an untouched new note", async () => {
    serve(() => stored);
    const page = await render(<NoteForm note={null} onSaved={() => {}} />);
    assert.equal(page.warnsOnLeave(), false);
    await page.type("Note", "a thought");
    assert.equal(page.warnsOnLeave(), true);
    await page.unmount();
    assert.equal(page.warnsOnLeave(), false, "removed with the form");
  });
});

describe("clearing a note search", () => {
  it("empties the fields as well as the results", async () => {
    serve(() => ({ items: [], tags: [], page: 1, pageSize: 20, total: 0 }));
    const page = await render(<NoteList initial={{ q: "mercy" }} />);
    assert.equal(page.field("Words").value, "mercy");
    await page.type("Tag", "grace");
    await page.click("Clear");
    assert.equal(page.field("Words").value, "");
    assert.equal(page.field("Tag").value, "");
    assert.equal(calls.at(-1)?.path, "/v1/public/notes?page=1");
    await page.unmount();
  });
});
