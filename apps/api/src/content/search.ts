/**
 * Public sermon search. Only a message's LIVE revision can ever match: every
 * query joins through `messages.live_revision_id`.
 *
 * Raw SQL (PostgreSQL full-text ranking). Every value is a bound parameter;
 * table names are unqualified and resolve through search_path.
 */
import {
  formatScriptureQuery,
  parseScriptureQuery,
  type ScriptureQuery,
} from "@repo/content";
import { Prisma, type DatabaseClient } from "@repo/db";
import type { SermonSort } from "@repo/types";

export interface PublicListParams {
  q?: string | undefined;
  topic?: string | undefined;
  book?: string | undefined;
  chapter?: number | undefined;
  verse?: number | undefined;
  sort?: SermonSort | undefined;
  page: number;
  pageSize: number;
}

export const escapeLike = (term: string): string =>
  term.replace(/[\\%_]/g, "\\$&");

/**
 * A revision matches a reference when one of its own references touches it:
 * same book, chapter in range and, for a verse search, overlapping verses (a
 * whole-chapter reference covers every verse).
 */
function touches(query: ScriptureQuery): Prisma.Sql {
  const verses =
    query.verseStart === null
      ? Prisma.empty
      : Prisma.sql`AND (x.verse_start IS NULL OR (
          x.verse_start <= ${query.verseEnd ?? query.verseStart}
          AND COALESCE(x.verse_end, x.verse_start) >= ${query.verseStart}))`;
  return Prisma.sql`EXISTS (
    SELECT 1 FROM message_revision_references x
    WHERE x.revision_id = r.id
      AND x.book = ${query.book}
      AND x.chapter BETWEEN ${query.chapterStart} AND ${query.chapterEnd}
      ${verses})`;
}

export async function searchRevisions(
  db: DatabaseClient,
  params: PublicListParams,
): Promise<{
  ids: string[];
  total: number;
  sort: SermonSort;
  reference: string | null;
}> {
  const typed = params.q?.trim().slice(0, 100) ?? "";
  // "Rom 8:28" searches Scripture references, not the words.
  const reference = typed === "" ? null : parseScriptureQuery(typed);
  const words = reference === null ? typed : "";

  const where: Prisma.Sql[] = [Prisma.sql`TRUE`];
  if (params.topic !== undefined) {
    where.push(Prisma.sql`r.topic_slugs @> ARRAY[${params.topic}]::text[]`);
  }
  if (params.book !== undefined) {
    where.push(Prisma.sql`r.scripture_books @> ARRAY[${params.book}]::text[]`);
    if (params.chapter !== undefined) {
      const verse = params.verse ?? null;
      where.push(
        touches({
          book: params.book,
          chapterStart: params.chapter,
          chapterEnd: params.chapter,
          verseStart: verse,
          verseEnd: verse,
        }),
      );
    }
  }
  if (reference !== null) where.push(touches(reference));

  let rank = Prisma.sql`0`;
  if (words !== "") {
    const query = Prisma.sql`websearch_to_tsquery('english', ${words})`;
    // The second branch keeps partial words in TITLES findable ("righteous").
    where.push(Prisma.sql`r.id IN (
      SELECT v.id FROM message_revisions v WHERE v.search_vector @@ ${query}
      UNION ALL
      SELECT t.id FROM messages lm
        JOIN message_revisions t ON t.id = lm.live_revision_id
        WHERE t.title ILIKE ${`%${escapeLike(words)}%`})`);
    rank = Prisma.sql`ts_rank(r.search_vector, ${query})`;
  }

  const sort: SermonSort =
    words === ""
      ? params.sort === "oldest"
        ? "oldest"
        : "newest"
      : (params.sort ?? "relevance");
  // The message id makes the order total, so paging never repeats a row.
  const order =
    sort === "relevance"
      ? Prisma.sql`${rank} DESC, m.first_published_at DESC, m.id DESC`
      : sort === "oldest"
        ? Prisma.sql`m.first_published_at ASC, m.id ASC`
        : Prisma.sql`m.first_published_at DESC, m.id DESC`;

  const from = Prisma.sql`FROM messages m
    JOIN message_revisions r ON r.id = m.live_revision_id
    WHERE ${Prisma.join(where, " AND ")}`;
  const [rows, counted] = await Promise.all([
    db.$queryRaw<{ id: string }[]>`SELECT r.id ${from} ORDER BY ${order}
      LIMIT ${params.pageSize} OFFSET ${(params.page - 1) * params.pageSize}`,
    db.$queryRaw<{ total: number }[]>`SELECT count(*)::int AS total ${from}`,
  ]);
  return {
    ids: rows.map((row) => row.id),
    total: counted[0]?.total ?? 0,
    sort,
    reference: reference === null ? null : formatScriptureQuery(reference),
  };
}
