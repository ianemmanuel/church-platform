import {
  MAX_REFERENCES_PER_MESSAGE,
  MAX_TOPICS_PER_MESSAGE,
  validateScriptureReference,
  validateTopicName,
} from "@repo/content";
import type { MessageDetail } from "@repo/types";

/**
 * The editor's form state and its conversion to and from the API's wire
 * shapes. Validation here is a CONVENIENCE for the author (instant messages,
 * disabled buttons): the API validates every field again and is the only
 * authority.
 */
export interface ScriptureRow {
  book: string;
  chapter: string;
  verseStart: string;
  verseEnd: string;
}

export interface FormState {
  title: string;
  excerpt: string;
  body: string;
  coverAlt: string;
  coverMediaId: string | null;
  scripture: ScriptureRow[];
  topics: string[];
}

export const emptyForm = (): FormState => ({
  title: "",
  excerpt: "",
  body: "",
  coverAlt: "",
  coverMediaId: null,
  scripture: [],
  topics: [],
});

export function fromDetail(message: MessageDetail): FormState {
  return {
    title: message.title,
    excerpt: message.excerpt,
    body: message.body,
    coverAlt: message.coverAlt ?? "",
    coverMediaId: message.coverMediaId,
    scripture: message.scripture.map((s) => ({
      book: s.book,
      chapter: String(s.chapter),
      verseStart: s.verseStart === null ? "" : String(s.verseStart),
      verseEnd: s.verseEnd === null ? "" : String(s.verseEnd),
    })),
    topics: message.topics.map((t) => t.name),
  };
}

const intOrNull = (text: string): number | null =>
  text.trim() === "" ? null : Number(text);

/** The wire shape for create and update. */
export function toFields(state: FormState) {
  return {
    title: state.title,
    excerpt: state.excerpt,
    body: state.body,
    coverAlt: state.coverAlt.trim() === "" ? null : state.coverAlt,
    coverMediaId: state.coverMediaId,
    scripture: state.scripture.map((row) => ({
      book: row.book,
      chapter: Number(row.chapter),
      verseStart: intOrNull(row.verseStart),
      verseEnd: intOrNull(row.verseEnd),
    })),
    topics: state.topics,
  };
}

export type FormErrors = Partial<
  Record<"title" | "excerpt" | "scripture" | "topics" | "coverAlt", string>
>;

export function validateForm(state: FormState): FormErrors {
  const errors: FormErrors = {};
  if (state.title.trim() === "") errors.title = "A title is required.";
  else if (state.title.trim().length > 200) {
    errors.title = "Titles are limited to 200 characters.";
  }
  if (state.excerpt.trim().length > 500) {
    errors.excerpt = "The summary is limited to 500 characters.";
  }
  if (state.coverAlt.trim().length > 200) {
    errors.coverAlt = "Alt text is limited to 200 characters.";
  }
  if (state.scripture.length > MAX_REFERENCES_PER_MESSAGE) {
    errors.scripture = `At most ${MAX_REFERENCES_PER_MESSAGE} references.`;
  }
  for (const [index, row] of state.scripture.entries()) {
    const result = validateScriptureReference({
      book: row.book,
      chapter: Number(row.chapter),
      verseStart: intOrNull(row.verseStart),
      verseEnd: intOrNull(row.verseEnd),
    });
    if (!result.ok) {
      errors.scripture = `Reference ${index + 1}: ${result.message}`;
      break;
    }
  }
  if (state.topics.length > MAX_TOPICS_PER_MESSAGE) {
    errors.topics = `At most ${MAX_TOPICS_PER_MESSAGE} topics.`;
  } else {
    for (const topic of state.topics) {
      const result = validateTopicName(topic);
      if (!result.ok) {
        errors.topics = result.message;
        break;
      }
    }
  }
  return errors;
}

export const isDirty = (current: FormState, saved: FormState): boolean =>
  JSON.stringify(current) !== JSON.stringify(saved);

/** "grace, faith" → ["grace", "faith"] (no duplicates, blanks dropped). */
export function parseTopicInput(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of text.split(",")) {
    const name = part.trim().replace(/\s+/g, " ");
    const key = name.toLowerCase();
    if (name !== "" && !seen.has(key)) {
      seen.add(key);
      out.push(name);
    }
  }
  return out;
}
