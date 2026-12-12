/**
 * The /sermons URL. Anything a visitor types into the address bar is
 * normalised here: an invalid filter is ignored, never sent to the API (which
 * would refuse it and look like an outage).
 */
import { isBookId } from "@repo/content";
import type { SermonSort } from "@repo/types";

export type SearchParams = Record<string, string | string[] | undefined>;

export interface SermonSearch {
  q?: string | undefined;
  topic?: string | undefined;
  book?: string | undefined;
  /** Unset: the API chooses (relevance for text, otherwise newest). */
  sort?: SermonSort | undefined;
  page: number;
}

const SORTS = ["relevance", "newest", "oldest"] as const;

const one = (value: string | string[] | undefined): string | undefined =>
  typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function parsePage(value: string | string[] | undefined): number {
  const page = Number.parseInt(one(value) ?? "1", 10);
  return Number.isFinite(page) ? Math.min(Math.max(page, 1), 10_000) : 1;
}

export function parseSermonSearch(raw: SearchParams): SermonSearch {
  const topic = one(raw["topic"]);
  const book = one(raw["book"])?.toUpperCase();
  return {
    q: one(raw["q"])?.slice(0, 100),
    topic:
      topic !== undefined && topic.length <= 80 && SLUG.test(topic)
        ? topic
        : undefined,
    book: book !== undefined && isBookId(book) ? book : undefined,
    sort: SORTS.find((s) => s === one(raw["sort"])),
    page: parsePage(raw["page"]),
  };
}

export function sermonsHref(search: Partial<SermonSearch>): string {
  const query = new URLSearchParams();
  if (search.q) query.set("q", search.q);
  if (search.topic) query.set("topic", search.topic);
  if (search.book) query.set("book", search.book);
  if (search.sort) query.set("sort", search.sort);
  if (search.page && search.page > 1) query.set("page", String(search.page));
  const text = query.toString();
  return text === "" ? "/sermons" : `/sermons?${text}`;
}
