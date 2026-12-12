import { BIBLE_BOOKS } from "@repo/content";
import type { Metadata } from "next";
import Link from "next/link";
import { SermonCard } from "@/components/sermon-card";
import { getFacets, listSermons } from "@/lib/content";

export const metadata: Metadata = {
  title: "Sermons",
  description: "Bible-based sermons: read, search and browse by topic or book.",
};

const PAGE_SIZE = 12;

type SearchParams = Record<string, string | string[] | undefined>;

const one = (value: string | string[] | undefined): string | undefined =>
  typeof value === "string" && value !== "" ? value : undefined;

function href(params: {
  q?: string | undefined;
  topic?: string | undefined;
  book?: string | undefined;
  page?: number;
}): string {
  const query = new URLSearchParams();
  if (params.q) query.set("q", params.q);
  if (params.topic) query.set("topic", params.topic);
  if (params.book) query.set("book", params.book);
  if (params.page && params.page > 1) query.set("page", String(params.page));
  const text = query.toString();
  return text === "" ? "/sermons" : `/sermons?${text}`;
}

const field =
  "h-10 rounded-md border bg-background px-3 text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

export default async function SermonsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const raw = await searchParams;
  const q = one(raw["q"])?.slice(0, 100);
  const topic = one(raw["topic"]);
  const book = one(raw["book"]);
  const page = Math.min(
    Math.max(Number.parseInt(one(raw["page"]) ?? "1", 10) || 1, 1),
    10_000,
  );

  const [list, facets] = await Promise.all([
    listSermons({ q, topic, book, page }),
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
          Read the messages, search them, or browse by topic and book of the
          Bible.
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
            placeholder="Title, summary or text"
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
      </p>

      {list.items.length > 0 && (
        <ul className="space-y-5">
          {list.items.map((sermon) => (
            <SermonCard key={sermon.slug} sermon={sermon} />
          ))}
        </ul>
      )}

      {pages > 1 && (
        <nav
          aria-label="Pagination"
          className="flex items-center justify-between"
        >
          {page > 1 ? (
            <Link
              rel="prev"
              href={href({ q, topic, book, page: page - 1 })}
              className="rounded-md border px-4 py-2 text-sm font-medium hover:bg-accent"
            >
              ← Newer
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
              href={href({ q, topic, book, page: page + 1 })}
              className="rounded-md border px-4 py-2 text-sm font-medium hover:bg-accent"
            >
              Older →
            </Link>
          ) : (
            <span />
          )}
        </nav>
      )}
    </main>
  );
}
