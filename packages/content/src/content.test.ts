import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  BIBLE_BOOKS,
  compareScriptureReferences,
  estimateReadingMinutes,
  formatScriptureReference,
  parseMarkdown,
  plainText,
  safeHref,
  slugify,
  validateBody,
  validateScriptureReference,
  validateTopicName,
  MAX_BODY_CHARS,
  type Block,
} from "./index.js";

describe("Bible catalogue", () => {
  it("has 66 books (39 + 27) and 1189 chapters, with unique ids", () => {
    assert.equal(BIBLE_BOOKS.length, 66);
    assert.equal(BIBLE_BOOKS.filter((b) => b.testament === "OT").length, 39);
    assert.equal(BIBLE_BOOKS.filter((b) => b.testament === "NT").length, 27);
    assert.equal(
      BIBLE_BOOKS.reduce((sum, b) => sum + b.chapters, 0),
      1189,
    );
    assert.equal(new Set(BIBLE_BOOKS.map((b) => b.id)).size, 66);
  });
});

describe("Scripture references", () => {
  const ok = (input: Parameters<typeof validateScriptureReference>[0]) => {
    const result = validateScriptureReference(input);
    assert.ok(result.ok, JSON.stringify(result));
    return result.reference;
  };
  const bad = (input: Parameters<typeof validateScriptureReference>[0]) =>
    assert.equal(validateScriptureReference(input).ok, false);

  it("accepts chapters, verses and ranges and formats them", () => {
    assert.equal(
      formatScriptureReference(ok({ book: "ROM", chapter: 8 })),
      "Romans 8",
    );
    assert.equal(
      formatScriptureReference(ok({ book: "JHN", chapter: 3, verseStart: 16 })),
      "John 3:16",
    );
    assert.equal(
      formatScriptureReference(
        ok({ book: "ROM", chapter: 8, verseStart: 28, verseEnd: 30 }),
      ),
      "Romans 8:28–30",
    );
    assert.equal(
      formatScriptureReference(ok({ book: "1CO", chapter: 13 })),
      "1 Corinthians 13",
    );
  });

  it("canonicalizes a one-verse range to a single verse", () => {
    assert.deepEqual(
      ok({ book: "PSA", chapter: 119, verseStart: 105, verseEnd: 105 }),
      { book: "PSA", chapter: 119, verseStart: 105, verseEnd: null },
    );
  });

  it("rejects unknown books, bad chapters and bad verses", () => {
    bad({ book: "XYZ", chapter: 1 });
    bad({ book: "Romans", chapter: 1 }); // names are not ids
    bad({ book: "ROM", chapter: 17 }); // Romans has 16
    bad({ book: "OBA", chapter: 2 }); // Obadiah has 1
    bad({ book: "ROM", chapter: 0 });
    bad({ book: "ROM", chapter: 1.5 });
    bad({ book: "ROM", chapter: "8" });
    bad({ book: "ROM", chapter: 8, verseStart: 0 });
    bad({ book: "ROM", chapter: 8, verseStart: 177 });
    bad({ book: "ROM", chapter: 8, verseStart: 30, verseEnd: 28 });
    bad({ book: "ROM", chapter: 8, verseEnd: 9 }); // range without a start
    bad({ book: null, chapter: 8 });
  });

  it("orders references in Bible order", () => {
    const refs = [
      ok({ book: "JHN", chapter: 3, verseStart: 16 }),
      ok({ book: "GEN", chapter: 1 }),
      ok({ book: "ROM", chapter: 8, verseStart: 1 }),
      ok({ book: "ROM", chapter: 3 }),
    ].sort(compareScriptureReferences);
    assert.deepEqual(refs.map(formatScriptureReference), [
      "Genesis 1",
      "John 3:16",
      "Romans 3",
      "Romans 8:1",
    ]);
  });
});

const para = (text: string): Block => ({
  type: "paragraph",
  children: [{ type: "text", text }],
});

describe("Markdown subset", () => {
  it("parses headings, paragraphs, quotes, lists and rules", () => {
    const blocks = parseMarkdown(
      [
        "# Big",
        "### Small",
        "",
        "One",
        "two",
        "",
        "> quoted",
        "> more",
        ">",
        "> second",
        "",
        "- a",
        "- b",
        "",
        "1. x",
        "2) y",
        "",
        "---",
      ].join("\n"),
    );
    assert.deepEqual(
      blocks.map((b) => b.type),
      ["heading", "heading", "paragraph", "quote", "list", "list", "rule"],
    );
    assert.equal((blocks[0] as { level: number }).level, 2);
    assert.equal((blocks[1] as { level: number }).level, 3);
    assert.deepEqual(blocks[2], para("One two"));
    const quote = blocks[3] as Extract<Block, { type: "quote" }>;
    assert.equal(quote.paragraphs.length, 2);
    assert.equal((blocks[4] as { ordered: boolean }).ordered, false);
    assert.equal((blocks[5] as { ordered: boolean }).ordered, true);
  });

  it("parses emphasis and links", () => {
    const [block] = parseMarkdown(
      "A **bold** and *italic* and _under_ and [site](https://example.org/x).",
    ) as Extract<Block, { type: "paragraph" }>[];
    const types = block?.children.map((c) => c.type);
    assert.deepEqual(types, [
      "text",
      "strong",
      "text",
      "em",
      "text",
      "em",
      "text",
      "link",
      "text",
    ]);
  });

  it("does not treat snake_case or stray markers as emphasis", () => {
    assert.deepEqual(
      parseMarkdown("my_variable_name")[0],
      para("my_variable_name"),
    );
    assert.deepEqual(parseMarkdown("2 * 3 * 4")[0], para("2 * 3 * 4"));
    assert.deepEqual(parseMarkdown("a ** b")[0], para("a ** b"));
  });

  it("keeps raw HTML and script as inert text", () => {
    const source = '<script>alert(1)</script><img src=x onerror="alert(1)">';
    assert.deepEqual(parseMarkdown(source)[0], para(source));
  });

  it("drops unsafe link targets, keeping the link text", () => {
    for (const href of [
      "javascript:alert(1)",
      "JaVaScRiPt:alert(1)",
      "data:text/html,<script>1</script>",
      "vbscript:x",
      "//evil.example",
      "/\\evil.example",
      "https://a.example/with space",
      "ftp://example.org",
    ]) {
      const [block] = parseMarkdown(`[click](${href})`) as Extract<
        Block,
        { type: "paragraph" }
      >[];
      assert.ok(
        block?.children.every((c) => c.type === "text"),
        `link kept for ${href}`,
      );
    }
    assert.equal(
      safeHref("https://example.org/a?b=1"),
      "https://example.org/a?b=1",
    );
    assert.equal(
      safeHref("mailto:pastor@example.org"),
      "mailto:pastor@example.org",
    );
    assert.equal(safeHref("/sermons/grace"), "/sermons/grace");
  });

  it("does not nest links and respects escapes", () => {
    const [block] = parseMarkdown(
      "[a [b](https://x.example) c](https://y.example)",
    ) as Extract<Block, { type: "paragraph" }>[];
    const links = (nodes: unknown[]): number =>
      nodes.reduce<number>(
        (n, node) =>
          n +
          ((node as { type: string }).type === "link" ? 1 : 0) +
          ("children" in (node as object)
            ? links((node as { children: unknown[] }).children)
            : 0),
        0,
      );
    assert.ok(links(block?.children ?? []) <= 1);
    assert.deepEqual(
      parseMarkdown("\\*not italic\\*")[0],
      para("*not italic*"),
    );
  });

  it("handles adversarial input in bounded time", () => {
    for (const source of [
      "[".repeat(MAX_BODY_CHARS),
      "*a ".repeat(33_000),
      "[a](".repeat(20_000),
      "**".repeat(50_000),
      "_x".repeat(50_000),
    ]) {
      const started = performance.now();
      parseMarkdown(source);
      assert.ok(performance.now() - started < 2000, "parsing was too slow");
    }
  });

  it("validates and normalizes the body", () => {
    assert.deepEqual(validateBody("a\r\nb"), { ok: true, body: "a\nb" });
    assert.equal(validateBody("x".repeat(MAX_BODY_CHARS + 1)).ok, false);
    assert.equal(validateBody("nul\u0000").ok, false);
    assert.equal(validateBody("bidi ‮ reversed").ok, false);
    assert.equal(validateBody(42).ok, false);
    assert.equal(validateBody("tab\tand\nnewline").ok, true);
  });

  it("derives reading time from the words, not the markup", () => {
    assert.equal(estimateReadingMinutes(""), 1);
    assert.equal(estimateReadingMinutes("word ".repeat(200)), 1);
    assert.equal(estimateReadingMinutes("word ".repeat(201)), 2);
    assert.equal(
      estimateReadingMinutes("**word** ".repeat(400)),
      2,
      "markup is not counted",
    );
    assert.equal(
      plainText("## Title\n\n- one\n- two\n\n> q"),
      "Title\none\ntwo\nq",
    );
  });
});

describe("Slugs and topics", () => {
  it("makes URL-safe slugs", () => {
    assert.equal(slugify("Grace Abounds!"), "grace-abounds");
    assert.equal(slugify("  Café — l'été  "), "cafe-lete");
    assert.equal(slugify("Romans 8:28–30"), "romans-8-28-30");
    assert.equal(slugify("日本語"), "");
    assert.equal(slugify("a".repeat(200)).length, 80);
    assert.ok(!slugify("../../etc/passwd").includes("/"));
  });
  it("validates topic names", () => {
    assert.deepEqual(validateTopicName("  Faith  & Works "), {
      ok: true,
      name: "Faith & Works",
      slug: "faith-works",
    });
    assert.equal(validateTopicName("").ok, false);
    assert.equal(validateTopicName("x".repeat(41)).ok, false);
    assert.equal(validateTopicName("<b>bold</b>").ok, false);
    assert.equal(validateTopicName("!!!").ok, false);
    assert.equal(validateTopicName(5).ok, false);
  });
});
