/** Private study-note limits and tag rules (pure). */
import { cleanLine } from "./fields.js";

export const NOTE_LIMITS = {
  title: 200,
  body: 20_000,
  tags: 10,
  tag: 30,
  references: 20,
  perMember: 2000,
} as const;

export type TagsResult =
  { ok: true; tags: string[] } | { ok: false; message: string };

/** Free-form tags: one line each, lower-cased, without repeats. */
export function normalizeTags(input: unknown): TagsResult {
  if (!Array.isArray(input)) {
    return { ok: false, message: "Tags must be a list." };
  }
  const tags = new Set<string>();
  for (const value of input as unknown[]) {
    const line = cleanLine(value, { label: "A tag", max: NOTE_LIMITS.tag });
    if (!line.ok) return { ok: false, message: line.message };
    if (line.value !== "") tags.add(line.value.toLowerCase());
  }
  return tags.size > NOTE_LIMITS.tags
    ? { ok: false, message: `A note has at most ${NOTE_LIMITS.tags} tags.` }
    : { ok: true, tags: [...tags] };
}
