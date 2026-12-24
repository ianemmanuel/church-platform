import type { RevisionDetail } from "@repo/types";
import { rowFromReference } from "@repo/ui/lib/scripture-rows";
import type { FormState } from "@/lib/message-form";

/** A snapshot in the shape the sermon preview draws. */
export const formFromRevision = (revision: RevisionDetail): FormState => ({
  title: revision.title,
  excerpt: revision.excerpt,
  body: revision.body,
  coverAlt: revision.cover?.alt ?? "",
  coverMediaId: null,
  scripture: revision.scripture.map(rowFromReference),
  topics: revision.topics.map((topic) => topic.name),
});
