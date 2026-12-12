import { BIBLE_BOOKS } from "@repo/content";
import type { Metadata } from "next";
import Link from "next/link";
import { SermonCard } from "@/components/sermon-card";
import { getFacets, listSermons } from "@/lib/content";
import {
  parseSermonSearch,
  sermonsHref as href,
  type SearchParams,
} from "@/lib/search-params";

export const metadata: Metadata = {
  title: "Sermons",
  description: "Bible-based sermons: read, search and browse by topic or book.",
};

const PAGE_SIZE = 12;

const field =
  "h-10 rounded-md border bg-background px-3 text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

export default async function SermonsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { q, topic, book, sort, page } = parseSermonSearch(await searchParams);

  const [list, facets] = await Promise.all([
    listSermons({ q, topic, book, sort, page }),
    getFacets(),
  ]);
  const pages = Math.max(1, Math.ceil(list.total / PAGE_SIZE));
  const filtered = Boolean(q ?? topic ?? book);
  const bookName = (id: string) =>
    BIBLE_BOOKS.find((b) => b.id === id)?.name ?? id;

  return (
    <main className="mx-auto max-w-4xl space-y-8 px-6 py-12">
      <header className="space-y-2">
        <h1 className="text-4xl font-semibold tracking-tight">Sermons</h1>
        <p className="text-lg text-muted-foreground">
          Search by words or by a passage such as “Romans 8:28” or “John 3”, or
          browse by topic and book of the Bible.
        </p>
      </header>

      <form
        action="/sermons"
        role="search"
        className="flex flex-wrap items-end gap-3"
      >
        <label className="flex min-w-48 flex-1 flex-col gap-1 text-sm font-medium">
          Search
          <input
            type="search"
            name="q"
            defaultValue={q}
            maxLength={100}
            placeholder="Words or a passage, e.g. Rom 8:28"
            className={field}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Topic
          <select name="topic" defaultValue={topic ?? ""} className={field}>
            <option value="">All topics</option>
            {facets.topics.map((t) => (
              <option key={t.slug} value={t.slug}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Book
          <select name="book" defaultValue={book ?? ""} className={field}>
            <option value="">All books</option>
            {facets.books.map((b) => (
              <option key={b.book} value={b.book}>
                {bookName(b.book)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Sort
          <select name="sort" defaultValue={sort ?? ""} className={field}>
            <option value="">Best match</option>
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
          </select>
        </label>
        <button
          type="submit"
          className="h-10 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
        >
          Search
        </button>
        {filtered && (
          <Link
            href="/sermons"
            className="text-sm underline underline-offset-4"
          >
            Clear filters
          </Link>
        )}
      </form>

      <p role="status" className="text-sm text-muted-foreground">
        {list.total === 0
          ? "No sermons found."
          : `${list.total} ${list.total === 1 ? "sermon" : "sermons"}${filtered ? " match" : ""}`}
        {list.reference !== null && ` · Passage: ${list.reference}`}
      </p>

      {list.total === 0 && filtered && (
        <p className="text-muted-foreground">
          Try fewer words, a wider passage (for example “Romans 8”), or clear
          the filters.
        </p>
      )}

      {list.total > 0 && list.items.length === 0 && (
        <p>
          There is nothing on this page.{" "}
          <Link
            href={href({ q, topic, book, sort })}
            className="underline underline-offset-4"
          >
            Go to the first page
          </Link>
        </p>
      )}

      {list.items.length > 0 && (
        <ul className="space-y-5">
          {list.items.map((sermon) => (
            <SermonCard key={sermon.slug} sermon={sermon} />
          ))}
        </ul>
      )}

      {pages > 1 && page <= pages && (
        <nav
          aria-label="Pagination"
          className="flex items-center justify-between"
        >
          {page > 1 ? (
            <Link
              rel="prev"
              href={href({ q, topic, book, sort, page: page - 1 })}
              className="rounded-md border px-4 py-2 text-sm font-medium hover:bg-accent"
            >
              ← Previous
            </Link>
          ) : (
            <span />
          )}
          <span className="text-sm text-muted-foreground">
            Page {page} of {pages}
          </span>
          {page < pages ? (
            <Link
              rel="next"
              href={href({ q, topic, book, sort, page: page + 1 })}
              className="rounded-md border px-4 py-2 text-sm font-medium hover:bg-accent"
            >
              Next →
            </Link>
          ) : (
            <span />
          )}
        </nav>
      )}
    </main>
  );
}
