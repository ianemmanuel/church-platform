/**
 * Form state of the Scripture editor and its conversion to the wire shape.
 * Validation is a convenience: the API validates every reference again.
 */
import {
  MAX_REFERENCES_PER_MESSAGE,
  validateScriptureReference,
  type ScriptureReference,
} from "@repo/content";

export interface ScriptureRow {
  book: string;
  chapter: string;
  verseStart: string;
  verseEnd: string;
}

const intOrNull = (text: string): number | null =>
  text.trim() === "" ? null : Number(text);
const text = (value: number | null): string =>
  value === null ? "" : String(value);

export const rowFromReference = (ref: ScriptureReference): ScriptureRow => ({
  book: ref.book,
  chapter: String(ref.chapter),
  verseStart: text(ref.verseStart),
  verseEnd: text(ref.verseEnd),
});

export const referenceFromRow = (row: ScriptureRow) => ({
  book: row.book,
  chapter: Number(row.chapter),
  verseStart: intOrNull(row.verseStart),
  verseEnd: intOrNull(row.verseEnd),
});

/** The first problem in the list, or null. */
export function scriptureRowsError(
  rows: readonly ScriptureRow[],
  max: number = MAX_REFERENCES_PER_MESSAGE,
): string | null {
  if (rows.length > max) return `At most ${max} references.`;
  for (const [index, row] of rows.entries()) {
    const result = validateScriptureReference(referenceFromRow(row));
    if (!result.ok) return `Reference ${index + 1}: ${result.message}`;
  }
  return null;
}
