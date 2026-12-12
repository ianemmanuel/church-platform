import { BIBLE_BOOKS, getBook } from "./bible.js";

/**
 * A structured Scripture reference: a book, a chapter and, optionally, a
 * verse or a verse range inside that chapter. `verseStart` null means the
 * whole chapter (then `verseEnd` is null too). A single verse has
 * `verseEnd` null. Canonical form: a range always has verseEnd > verseStart.
 */
export interface ScriptureReference {
  book: string;
  chapter: number;
  verseStart: number | null;
  verseEnd: number | null;
}

/** The longest chapter of the Bible (Psalm 119) has 176 verses. */
export const MAX_VERSE = 176;
export const MAX_REFERENCES_PER_MESSAGE = 20;

export type ScriptureValidation =
  { ok: true; reference: ScriptureReference } | { ok: false; message: string };

const isPositiveInt = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 1;

/**
 * Validates untrusted input and returns the canonical reference. Only the
 * four known fields are read; anything else is ignored by the caller's
 * strict schema.
 */
export function validateScriptureReference(input: {
  book: unknown;
  chapter: unknown;
  verseStart?: unknown;
  verseEnd?: unknown;
}): ScriptureValidation {
  const book = typeof input.book === "string" ? getBook(input.book) : undefined;
  if (book === undefined) {
    return { ok: false, message: "Unknown book of the Bible." };
  }
  if (!isPositiveInt(input.chapter) || input.chapter > book.chapters) {
    return {
      ok: false,
      message: `${book.name} has ${book.chapters} chapter${book.chapters === 1 ? "" : "s"}.`,
    };
  }
  const start = input.verseStart ?? null;
  const end = input.verseEnd ?? null;
  if (start === null) {
    if (end !== null) {
      return {
        ok: false,
        message: "A verse range needs a starting verse.",
      };
    }
    return {
      ok: true,
      reference: {
        book: book.id,
        chapter: input.chapter,
        verseStart: null,
        verseEnd: null,
      },
    };
  }
  if (!isPositiveInt(start) || start > MAX_VERSE) {
    return {
      ok: false,
      message: `Verses are numbered 1 to ${MAX_VERSE}.`,
    };
  }
  if (end !== null) {
    if (!isPositiveInt(end) || end > MAX_VERSE) {
      return { ok: false, message: `Verses are numbered 1 to ${MAX_VERSE}.` };
    }
    if (end < start) {
      return {
        ok: false,
        message: "The last verse cannot come before the first.",
      };
    }
  }
  return {
    ok: true,
    reference: {
      book: book.id,
      chapter: input.chapter,
      verseStart: start,
      // A "range" of one verse is that single verse.
      verseEnd: end === null || end === start ? null : end,
    },
  };
}

/** "Romans 8:28–30", "John 3:16", "Psalms 23". */
export function formatScriptureReference(ref: ScriptureReference): string {
  const name = getBook(ref.book)?.name ?? ref.book;
  if (ref.verseStart === null) return `${name} ${ref.chapter}`;
  if (ref.verseEnd === null) {
    return `${name} ${ref.chapter}:${ref.verseStart}`;
  }
  return `${name} ${ref.chapter}:${ref.verseStart}–${ref.verseEnd}`;
}

const bookIndex = new Map(BIBLE_BOOKS.map((book, index) => [book.id, index]));

/** Canonical Bible order (book, chapter, verse). */
export function compareScriptureReferences(
  a: ScriptureReference,
  b: ScriptureReference,
): number {
  return (
    (bookIndex.get(a.book) ?? 0) - (bookIndex.get(b.book) ?? 0) ||
    a.chapter - b.chapter ||
    (a.verseStart ?? 0) - (b.verseStart ?? 0) ||
    (a.verseEnd ?? 0) - (b.verseEnd ?? 0)
  );
}

/** Stable identity of a reference, used to drop duplicates. */
export const scriptureReferenceKey = (ref: ScriptureReference): string =>
  `${ref.book}.${ref.chapter}.${ref.verseStart ?? 0}.${ref.verseEnd ?? 0}`;
