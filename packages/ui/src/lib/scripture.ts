import { formatScriptureReference } from "@repo/content";

export interface ScriptureLike {
  book: string;
  chapter: number;
  verseStart: number | null;
  verseEnd: number | null;
}

/** "Romans 8:28–30"; unknown book ids fall back to the id. */
export function scriptureLabel(reference: ScriptureLike): string {
  try {
    return formatScriptureReference(reference);
  } catch {
    return `${reference.book} ${reference.chapter}`;
  }
}
