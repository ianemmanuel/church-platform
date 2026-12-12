/**
 * Slug and topic rules, shared so the API and the admin preview agree.
 */

/**
 * A URL-safe slug: lower-case ASCII letters, digits and single hyphens.
 * Accents are folded (é → e); anything else becomes a hyphen. Returns ""
 * when nothing usable remains (the caller supplies a fallback).
 */
export function slugify(input: string, maxLength = 80): string {
  const slug = input
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLength)
    .replace(/-+$/g, "");
  return slug;
}

export type TopicValidation =
  { ok: true; name: string; slug: string } | { ok: false; message: string };

export const MAX_TOPICS_PER_MESSAGE = 5;
export const MAX_TOPIC_NAME_LENGTH = 40;

/** A topic is a short human label; its slug is derived, never supplied. */
export function validateTopicName(input: unknown): TopicValidation {
  if (typeof input !== "string") {
    return { ok: false, message: "A topic must be text." };
  }
  const name = input.trim().replace(/\s+/g, " ");
  if (name === "" || name.length > MAX_TOPIC_NAME_LENGTH) {
    return {
      ok: false,
      message: `A topic is 1 to ${MAX_TOPIC_NAME_LENGTH} characters.`,
    };
  }
  // eslint-disable-next-line no-control-regex -- rejecting control characters is the point
  if (/[\u0000-\u001F\u007F<>]/.test(name)) {
    return {
      ok: false,
      message: "A topic contains characters that are not allowed.",
    };
  }
  const slug = slugify(name, 60);
  if (slug === "") {
    return { ok: false, message: "A topic needs letters or digits." };
  }
  return { ok: true, name, slug };
}
