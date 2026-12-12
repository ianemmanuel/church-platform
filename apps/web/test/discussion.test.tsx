import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { calls, render, serve } from "./dom";

const comment = (id: string, body: string) => ({
  id,
  body,
  author: "Ada",
  createdAt: "2026-12-01T00:00:00.000Z",
  edited: false,
  replies: [],
});

const { Discussion } = await import("@/components/discussion");

/** Ten comments per page; `count` of them exist, and two are "mine". */
function discussion() {
  let count = 10;
  serve((call) => {
    if (call.method === "POST") {
      if (call.path.endsWith("/comments")) count += 1;
      return { id: "new" };
    }
    if (call.method === "DELETE") return {};
    if (call.path.endsWith("/mine")) {
      return {
        canComment: true,
        displayName: "Ada",
        comments: [{ id: "c1", editableUntil: null }],
      };
    }
    const page = Number(
      new URL(call.path, "https://x").searchParams.get("page"),
    );
    const first = (page - 1) * 10 + 1;
    const length = Math.max(0, Math.min(10, count - first + 1));
    return {
      items: Array.from({ length }, (_, i) =>
        comment(`c${first + i}`, `Comment ${first + i}.`),
      ),
      page,
      pageSize: 10,
      total: count,
    };
  });
  return render(<Discussion slug="s" />);
}

describe("discussion drafts and pages", () => {
  it("keeps the unsent comment through delete and report", async () => {
    const page = await discussion();
    await page.type("Comment as Ada", "Half written");
    await page.click("Delete");
    // The second "Delete" is the confirmation.
    const confirm = page
      .all<HTMLButtonElement>("button")
      .filter((b) => b.textContent === "Delete");
    assert.ok(confirm.length > 0);
    const { act } = await import("react");
    await act(() => {
      confirm[0]?.click();
      return Promise.resolve();
    });
    await act(() => new Promise<void>((done) => setTimeout(done, 30)));
    assert.ok(calls.some((c) => c.method === "DELETE"));
    assert.equal(page.field("Comment as Ada").value, "Half written");

    await page.click("Report");
    await page.submit("Why are you reporting this?");
    assert.ok(calls.some((c) => c.path.endsWith("/reports")));
    assert.equal(page.field("Comment as Ada").value, "Half written");
    await page.unmount();
  });

  it("keeps the unsent comment when a reply is posted", async () => {
    const page = await discussion();
    await page.type("Comment as Ada", "Still here");
    await page.click("Reply");
    await page.type("Reply to Ada", "A reply");
    await page.submit("Reply to Ada");
    assert.equal(page.field("Comment as Ada").value, "Still here");
    await page.unmount();
  });

  it("cannot be sent twice while the new page is loading", async () => {
    const page = await discussion();
    const answer = globalThis.fetch;
    let release = () => {};
    const held = new Promise<void>((done) => (release = done));
    // The post succeeds; the reload of the list is slow.
    globalThis.fetch = async (url, init) => {
      if ((url as string).endsWith("comments?page=1")) await held;
      return answer(url, init);
    };
    await page.type("Comment as Ada", "Only once");
    await page.submit("Comment as Ada");
    assert.equal(page.field("Comment as Ada").matches(":disabled"), true);
    release();
    await page.settle();
    assert.equal(page.field("Comment as Ada").value, "");
    await page.unmount();
  });

  it("shows the page that holds a new comment", async () => {
    const page = await discussion();
    assert.doesNotMatch(page.text(), /Comment 11\./);
    await page.type("Comment as Ada", "Number eleven");
    await page.submit("Comment as Ada");
    assert.match(page.text(), /Comment 11\./);
    assert.doesNotMatch(page.text(), /Comment 10\./);
    assert.equal(page.field("Comment as Ada").value, "");
    await page.unmount();
  });
});
