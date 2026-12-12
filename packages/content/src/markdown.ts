/**
 * The message body format: a deliberately small Markdown subset, stored as
 * plain text and parsed into a typed tree. Rendering the tree with React
 * (which escapes every string) means no stored HTML is ever injected: raw
 * HTML in the source is simply shown as text. There is no image, embed or
 * script syntax, and links are limited to http(s), mailto and same-site
 * paths.
 *
 * Supported: `##`/`###` headings (a single `#` is treated as `##`, because
 * the page title is the h1), paragraphs, `>` quotes, `-`/`*` bullet lists,
 * `1.` numbered lists, `---` rules, **bold**, *italic* / _italic_ and
 * [text](url). A backslash escapes the next punctuation character.
 *
 * Pure and bounded: input is length-limited by `validateBody`, and every
 * inline search looks only a fixed distance ahead, so adversarial input
 * cannot make parsing quadratic.
 */
export type Inline =
  | { type: "text"; text: string }
  | { type: "strong"; children: Inline[] }
  | { type: "em"; children: Inline[] }
  | { type: "link"; href: string; children: Inline[] };

export type Block =
  | { type: "heading"; level: 2 | 3; children: Inline[] }
  | { type: "paragraph"; children: Inline[] }
  | { type: "quote"; paragraphs: Inline[][] }
  | { type: "list"; ordered: boolean; items: Inline[][] }
  | { type: "rule" };

export const MAX_BODY_CHARS = 100_000;

// C0 controls except tab/newline/carriage return, DEL, and the bidirectional
// override/isolate characters (used to disguise text).
const FORBIDDEN_CHARS =
  // eslint-disable-next-line no-control-regex -- rejecting control characters is the point
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F‪-‮⁦-⁩]/;

export type BodyValidation =
  { ok: true; body: string } | { ok: false; message: string };

/** Validates and normalizes untrusted body text (CRLF → LF). */
export function validateBody(input: unknown): BodyValidation {
  if (typeof input !== "string") {
    return { ok: false, message: "The message text must be text." };
  }
  const body = input.replace(/\r\n?/g, "\n");
  if (body.length > MAX_BODY_CHARS) {
    return {
      ok: false,
      message: `The message text is limited to ${MAX_BODY_CHARS.toLocaleString("en-US")} characters.`,
    };
  }
  if (FORBIDDEN_CHARS.test(body)) {
    return {
      ok: false,
      message: "The message text contains characters that are not allowed.",
    };
  }
  return { ok: true, body };
}

/**
 * Returns a link target that is safe to put in an `href`, or null. Allowed:
 * absolute http(s) and mailto URLs, and same-site paths such as `/sermons`.
 */
export function safeHref(raw: string): string | null {
  const url = raw.trim();
  if (url === "" || url.length > 2000) return null;
  // eslint-disable-next-line no-control-regex -- rejecting control characters is the point
  if (/[\s\u0000-\u001F\u007F]/.test(url)) return null;
  if (url.startsWith("/")) {
    return url.startsWith("//") || url.startsWith("/\\") ? null : url;
  }
  try {
    const parsed = new URL(url);
    return ["http:", "https:", "mailto:"].includes(parsed.protocol)
      ? parsed.href
      : null;
  } catch {
    return null;
  }
}

const ESCAPABLE = new Set("\\*_[]()#>-`".split(""));
const EMPHASIS_WINDOW = 1000;
const LINK_TEXT_WINDOW = 300;
const LINK_URL_WINDOW = 2000;
const MAX_DEPTH = 3;

const isWordChar = (char: string | undefined): boolean =>
  char !== undefined && /[\p{L}\p{N}]/u.test(char);

/** Finds `token` within `window` characters after `from`; -1 if absent. */
function findWithin(
  text: string,
  token: string,
  from: number,
  window: number,
): number {
  const found = text.slice(from, from + window + token.length).indexOf(token);
  return found === -1 ? -1 : from + found;
}

function parseInline(text: string, depth = 0, inLink = false): Inline[] {
  const out: Inline[] = [];
  let buffer = "";
  const flush = () => {
    if (buffer !== "") {
      out.push({ type: "text", text: buffer });
      buffer = "";
    }
  };
  let i = 0;
  while (i < text.length) {
    const char = text[i] as string;

    if (
      char === "\\" &&
      i + 1 < text.length &&
      ESCAPABLE.has(text[i + 1] as string)
    ) {
      buffer += text[i + 1];
      i += 2;
      continue;
    }

    if (depth < MAX_DEPTH) {
      if (char === "*" && text[i + 1] === "*") {
        const close = findWithin(text, "**", i + 2, EMPHASIS_WINDOW);
        if (close > i + 2 && !/^\s|\s$/.test(text.slice(i + 2, close))) {
          flush();
          out.push({
            type: "strong",
            children: parseInline(text.slice(i + 2, close), depth + 1, inLink),
          });
          i = close + 2;
          continue;
        }
      } else if (char === "*" || char === "_") {
        const boundaryOk = char === "*" || !isWordChar(text[i - 1]);
        const close = boundaryOk
          ? findWithin(text, char, i + 1, EMPHASIS_WINDOW)
          : -1;
        const inner = close > i + 1 ? text.slice(i + 1, close) : "";
        if (
          inner !== "" &&
          !/^\s|\s$/.test(inner) &&
          (char === "*" || !isWordChar(text[close + 1]))
        ) {
          flush();
          out.push({
            type: "em",
            children: parseInline(inner, depth + 1, inLink),
          });
          i = close + 1;
          continue;
        }
      } else if (char === "[" && !inLink) {
        const closeText = findWithin(text, "]", i + 1, LINK_TEXT_WINDOW);
        if (closeText > i + 1 && text[closeText + 1] === "(") {
          const closeUrl = findWithin(
            text,
            ")",
            closeText + 2,
            LINK_URL_WINDOW,
          );
          const href =
            closeUrl === -1
              ? null
              : safeHref(text.slice(closeText + 2, closeUrl));
          if (href !== null) {
            flush();
            out.push({
              type: "link",
              href,
              children: parseInline(
                text.slice(i + 1, closeText),
                depth + 1,
                true,
              ),
            });
            i = closeUrl + 1;
            continue;
          }
        }
      }
    }

    buffer += char;
    i += 1;
  }
  flush();
  return out;
}

const HEADING = /^(#{1,3})\s+(.+?)\s*#*\s*$/;
const RULE = /^(?:-{3,}|\*{3,}|_{3,})\s*$/;
const QUOTE = /^>\s?(.*)$/;
const BULLET = /^[-*]\s+(.*)$/;
const NUMBERED = /^\d{1,3}[.)]\s+(.*)$/;

const startsBlock = (line: string): boolean =>
  HEADING.test(line) ||
  RULE.test(line) ||
  QUOTE.test(line) ||
  BULLET.test(line) ||
  NUMBERED.test(line);

/** Parses a (validated) body into blocks. */
export function parseMarkdown(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = (lines[i] as string).trimEnd();
    if (line.trim() === "") {
      i += 1;
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading !== null) {
      blocks.push({
        type: "heading",
        level: (heading[1] as string).length >= 3 ? 3 : 2,
        children: parseInline(heading[2] as string),
      });
      i += 1;
      continue;
    }
    if (RULE.test(line)) {
      blocks.push({ type: "rule" });
      i += 1;
      continue;
    }
    if (QUOTE.test(line)) {
      const paragraphs: string[][] = [[]];
      while (i < lines.length) {
        const match = QUOTE.exec((lines[i] as string).trimEnd());
        if (match === null) break;
        const content = (match[1] as string).trim();
        if (content === "") paragraphs.push([]);
        else (paragraphs[paragraphs.length - 1] as string[]).push(content);
        i += 1;
      }
      blocks.push({
        type: "quote",
        paragraphs: paragraphs
          .filter((p) => p.length > 0)
          .map((p) => parseInline(p.join(" "))),
      });
      continue;
    }
    const bullet = BULLET.test(line);
    if (bullet || NUMBERED.test(line)) {
      const pattern = bullet ? BULLET : NUMBERED;
      const items: Inline[][] = [];
      while (i < lines.length) {
        const match = pattern.exec((lines[i] as string).trimEnd());
        if (match === null) break;
        items.push(parseInline((match[1] as string).trim()));
        i += 1;
      }
      blocks.push({ type: "list", ordered: !bullet, items });
      continue;
    }
    const paragraph: string[] = [];
    while (i < lines.length) {
      const current = (lines[i] as string).trimEnd();
      if (
        current.trim() === "" ||
        (paragraph.length > 0 && startsBlock(current))
      ) {
        break;
      }
      paragraph.push(current.trim());
      i += 1;
    }
    blocks.push({
      type: "paragraph",
      children: parseInline(paragraph.join(" ")),
    });
  }
  return blocks;
}

function inlineText(nodes: readonly Inline[]): string {
  return nodes
    .map((node) =>
      node.type === "text" ? node.text : inlineText(node.children),
    )
    .join("");
}

/** The words of a body without markup, one string with spaces between blocks. */
export function plainText(source: string): string {
  return parseMarkdown(source)
    .flatMap((block): string[] => {
      switch (block.type) {
        case "heading":
        case "paragraph":
          return [inlineText(block.children)];
        case "quote":
          return block.paragraphs.map(inlineText);
        case "list":
          return block.items.map(inlineText);
        case "rule":
          return [];
      }
    })
    .join("\n");
}

export function countWords(text: string): number {
  return text.split(/\s+/).filter((token) => /[\p{L}\p{N}]/u.test(token))
    .length;
}

const WORDS_PER_MINUTE = 200;

/** Estimated reading time, derived by the server from the body, minimum 1. */
export function estimateReadingMinutes(source: string): number {
  return Math.max(
    1,
    Math.ceil(countWords(plainText(source)) / WORDS_PER_MINUTE),
  );
}
