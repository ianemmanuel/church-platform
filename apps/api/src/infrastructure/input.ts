/** Turns the shared text and Scripture rules into API field errors. */
import {
  cleanLine,
  cleanText,
  compareScriptureReferences,
  scriptureReferenceKey,
  validateScriptureReference,
  type ScriptureReference,
  type TextResult,
} from "@repo/content";
import { AppError } from "../http/errors.js";

export const invalidField = (field: string, message: string) =>
  new AppError(400, "INVALID_FIELD", message, { details: { field } });

const unwrap = (field: string, result: TextResult): string => {
  if (!result.ok) throw invalidField(field, result.message);
  return result.value;
};

interface Bounds {
  max: number;
  min?: number;
}

export const lineField = (value: unknown, field: string, bounds: Bounds) =>
  unwrap(field, cleanLine(value, { label: field, ...bounds }));

export const textField = (value: unknown, field: string, bounds: Bounds) =>
  unwrap(field, cleanText(value, { label: field, ...bounds }));

/** A list of references: validated, deduplicated, in Bible order. */
export function scriptureList(
  value: unknown,
  max: number,
  what: string,
): ScriptureReference[] {
  if (!Array.isArray(value)) {
    throw invalidField("scripture", "Scripture references must be a list.");
  }
  const seen = new Map<string, ScriptureReference>();
  for (const item of value as unknown[]) {
    const input =
      typeof item === "object" && item !== null
        ? (item as Record<string, unknown>)
        : {};
    const result = validateScriptureReference({
      book: input["book"],
      chapter: input["chapter"],
      verseStart: input["verseStart"],
      verseEnd: input["verseEnd"],
    });
    if (!result.ok) throw invalidField("scripture", result.message);
    seen.set(scriptureReferenceKey(result.reference), result.reference);
  }
  if (seen.size > max) {
    throw invalidField(
      "scripture",
      `${what} has at most ${max} Scripture references.`,
    );
  }
  return [...seen.values()].sort(compareScriptureReferences);
}

/** Makes a search term literal inside a LIKE pattern. */
export const escapeLike = (value: string) => value.replace(/[\\%_]/g, "\\$&");
