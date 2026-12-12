import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseSermonSearch, sermonsHref } from "./search-params";

describe("sermon search parameters", () => {
  it("keeps valid filters", () => {
    assert.deepEqual(
      parseSermonSearch({
        q: " grace ",
        topic: "new-life",
        book: "rom",
        page: "3",
      }),
      { q: "grace", topic: "new-life", book: "ROM", sort: undefined, page: 3 },
    );
  });

  it("ignores invalid filters instead of failing", () => {
    for (const raw of [
      { topic: "Bad Topic" },
      { topic: "a".repeat(81) },
      { book: "XXX" },
      { topic: ["a", "b"] },
    ]) {
      const parsed = parseSermonSearch(raw);
      assert.equal(parsed.topic, undefined);
      assert.equal(parsed.book, undefined);
    }
    for (const page of ["0", "-4", "abc", undefined]) {
      assert.equal(parseSermonSearch({ page }).page, 1);
    }
    assert.equal(parseSermonSearch({ page: "999999999" }).page, 10_000);
    assert.equal(parseSermonSearch({ q: "x".repeat(300) }).q?.length, 100);
  });

  it("drops characters the API would refuse", () => {
    assert.equal(parseSermonSearch({ q: "a\u0000b\u001b" }).q, "ab");
    assert.equal(parseSermonSearch({ q: "\u0000" }).q, undefined);
  });

  it("accepts only known sort orders", () => {
    assert.equal(parseSermonSearch({ sort: "oldest" }).sort, "oldest");
    assert.equal(parseSermonSearch({ sort: "views" }).sort, undefined);
    assert.equal(
      sermonsHref({ q: "Rom 8:28", sort: "newest" }),
      "/sermons?q=Rom+8%3A28&sort=newest",
    );
  });

  it("builds shareable URLs and omits defaults", () => {
    assert.equal(sermonsHref({ page: 1 }), "/sermons");
    assert.equal(
      sermonsHref({ q: "a b&c", book: "JHN", page: 2 }),
      "/sermons?q=a+b%26c&book=JHN&page=2",
    );
  });
});
