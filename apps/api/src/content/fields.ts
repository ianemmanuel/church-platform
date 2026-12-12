/**
 * Validation and normalization of the editable message fields. Used on every
 * write; the HTTP layer's schemas only shape the request, THIS decides what is
 * valid. Returns canonical values (trimmed, deduplicated, in Bible order).
 */
import {
  compareScriptureReferences,
  MAX_REFERENCES_PER_MESSAGE,
  MAX_TOPICS_PER_MESSAGE,
  scriptureReferenceKey,
  validateBody,
  validateScriptureReference,
  validateTopicName,
  type ScriptureReference,
} from "@repo/content";
import { AppError } from "../http/errors.js";

export const MAX_TITLE = 200;
export const MAX_EXCERPT = 500;
export const MAX_COVER_ALT = 200;

export interface MessageFields {
  title: string;
  excerpt: string;
  body: string;
  coverAlt: string | null;
  coverMediaId: string | null;
  scripture: ScriptureReference[];
  topics: { name: string; slug: string }[];
}

export interface RawFields {
  title?: unknown;
  excerpt?: unknown;
  body?: unknown;
  coverAlt?: unknown;
  coverMediaId?: unknown;
  scripture?: unknown;
  topics?: unknown;
}

const invalid = (field: string, message: string) =>
  new AppError(400, "INVALID_FIELD", message, { details: { field } });

// eslint-disable-next-line no-control-regex -- rejecting control characters is the point
const CONTROL = /[\u0000-\u0008\u000B-\u001F\u007F‪-‮⁦-⁩]/;

function line(value: unknown, field: string, max: number, min: number): string {
  if (typeof value !== "string") throw invalid(field, `${field} must be text.`);
  const text = value.trim().replace(/[ \t]+/g, " ");
  if (CONTROL.test(text) || text.includes("\n")) {
    throw invalid(field, `${field} contains characters that are not allowed.`);
  }
  if (text.length < min || text.length > max) {
    throw invalid(
      field,
      min === 0
        ? `${field} is limited to ${max} characters.`
        : `${field} must be ${min} to ${max} characters.`,
    );
  }
  return text;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Validates only the fields that are present. */
export function normalizeFields(raw: RawFields): Partial<MessageFields> {
  const out: Partial<MessageFields> = {};
  if (raw.title !== undefined)
    out.title = line(raw.title, "title", MAX_TITLE, 1);
  if (raw.excerpt !== undefined) {
    out.excerpt = line(raw.excerpt, "excerpt", MAX_EXCERPT, 0);
  }
  if (raw.body !== undefined) {
    const body = validateBody(raw.body);
    if (!body.ok) throw invalid("body", body.message);
    out.body = body.body;
  }
  if (raw.coverAlt !== undefined) {
    out.coverAlt =
      raw.coverAlt === null || raw.coverAlt === ""
        ? null
        : line(raw.coverAlt, "coverAlt", MAX_COVER_ALT, 1);
  }
  if (raw.coverMediaId !== undefined) {
    if (raw.coverMediaId === null) out.coverMediaId = null;
    else if (
      typeof raw.coverMediaId === "string" &&
      UUID.test(raw.coverMediaId)
    ) {
      out.coverMediaId = raw.coverMediaId;
    } else throw invalid("coverMediaId", "The cover image is not valid.");
  }
  if (raw.scripture !== undefined) {
    if (!Array.isArray(raw.scripture)) {
      throw invalid("scripture", "Scripture references must be a list.");
    }
    const seen = new Map<string, ScriptureReference>();
    for (const item of raw.scripture as unknown[]) {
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
      if (!result.ok) throw invalid("scripture", result.message);
      seen.set(scriptureReferenceKey(result.reference), result.reference);
    }
    if (seen.size > MAX_REFERENCES_PER_MESSAGE) {
      throw invalid(
        "scripture",
        `A message has at most ${MAX_REFERENCES_PER_MESSAGE} Scripture references.`,
      );
    }
    out.scripture = [...seen.values()].sort(compareScriptureReferences);
  }
  if (raw.topics !== undefined) {
    if (!Array.isArray(raw.topics)) {
      throw invalid("topics", "Topics must be a list.");
    }
    const seen = new Map<string, { name: string; slug: string }>();
    for (const item of raw.topics as unknown[]) {
      const result = validateTopicName(item);
      if (!result.ok) throw invalid("topics", result.message);
      if (!seen.has(result.slug)) {
        seen.set(result.slug, { name: result.name, slug: result.slug });
      }
    }
    if (seen.size > MAX_TOPICS_PER_MESSAGE) {
      throw invalid(
        "topics",
        `A message has at most ${MAX_TOPICS_PER_MESSAGE} topics.`,
      );
    }
    out.topics = [...seen.values()];
  }
  return out;
}
