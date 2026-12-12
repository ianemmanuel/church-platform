/**
 * Editing helpers for the body textarea: pure functions that return the new
 * text and selection, so they can be tested without a browser.
 */
export type Format =
  "bold" | "italic" | "heading" | "quote" | "list" | "numbered" | "link";

export interface Edit {
  text: string;
  selectionStart: number;
  selectionEnd: number;
}

function wrap(
  text: string,
  start: number,
  end: number,
  mark: string,
  placeholder: string,
): Edit {
  const selected = text.slice(start, end) || placeholder;
  const next = `${text.slice(0, start)}${mark}${selected}${mark}${text.slice(end)}`;
  return {
    text: next,
    selectionStart: start + mark.length,
    selectionEnd: start + mark.length + selected.length,
  };
}

/** Prefixes every line touched by the selection. */
function prefixLines(
  text: string,
  start: number,
  end: number,
  prefix: (index: number) => string,
): Edit {
  const lineStart = text.lastIndexOf("\n", start - 1) + 1;
  const nl = text.indexOf("\n", end);
  const lineEnd = nl === -1 ? text.length : nl;
  const lines = text.slice(lineStart, lineEnd).split("\n");
  const changed = lines.map((line, i) => `${prefix(i)}${line}`).join("\n");
  return {
    text: text.slice(0, lineStart) + changed + text.slice(lineEnd),
    selectionStart: lineStart,
    selectionEnd: lineStart + changed.length,
  };
}

export function applyFormat(
  text: string,
  start: number,
  end: number,
  format: Format,
): Edit {
  switch (format) {
    case "bold":
      return wrap(text, start, end, "**", "bold text");
    case "italic":
      return wrap(text, start, end, "*", "italic text");
    case "heading":
      return prefixLines(text, start, end, () => "## ");
    case "quote":
      return prefixLines(text, start, end, () => "> ");
    case "list":
      return prefixLines(text, start, end, () => "- ");
    case "numbered":
      return prefixLines(text, start, end, (i) => `${i + 1}. `);
    case "link": {
      const label = text.slice(start, end) || "link text";
      const insert = `[${label}](https://)`;
      const urlStart = start + label.length + 3;
      return {
        text: text.slice(0, start) + insert + text.slice(end),
        selectionStart: urlStart,
        selectionEnd: urlStart + "https://".length,
      };
    }
  }
}
