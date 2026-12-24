import { canonical } from "@/lib/seo";
import { BIBLE_BOOKS } from "@repo/content";
import { Button } from "@repo/ui/components/button";
import { Input } from "@repo/ui/components/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@repo/ui/components/native-select";
import { EmptyState } from "@repo/ui/components/empty-state";
import { Pager } from "@repo/ui/components/pager";
import { SearchIcon, SearchXIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PageMain, PageTitle } from "@/components/page";
import { SermonGrid } from "@/components/sermon-card";
import { getFacets, listSermons } from "@/lib/content";
import {
  parseSermonSearch,
  sermonsHref as href,
  type SearchParams,
} from "@/lib/search-params";

export const metadata: Metadata = {
  title: "Sermons",
  ...canonical("/sermons"),
  description: "Bible-based sermons: read, search and browse by topic or book.",
};

const PAGE_SIZE = 12;

const label = "flex flex-col gap-1.5 text-sm font-medium";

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
    <PageMain width="wide" className="space-y-10">
      <PageTitle
        title="Sermons"
        intro="Search by words or by a passage such as “Romans 8:28” or “John 3”, or browse by topic and book of the Bible."
      />

      <form
        id="search"
        action="/sermons"
        role="search"
        className="grid gap-4 rounded-xl border bg-ivory p-4 sm:grid-cols-3 sm:p-6 lg:grid-cols-[2fr_1fr_1fr_1fr_auto] lg:items-end"
      >
        <label className={`${label} sm:col-span-3 lg:col-span-1`}>
          Search
          <span className="relative block">
            <SearchIcon
              aria-hidden
              className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              type="search"
              name="q"
              defaultValue={q}
              maxLength={100}
              placeholder="Words or a passage, e.g. Rom 8:28…"
              className="pl-9"
            />
          </span>
        </label>
        <label className={label}>
          Topic
          <NativeSelect name="topic" defaultValue={topic ?? ""}>
            <NativeSelectOption value="">All topics</NativeSelectOption>
            {facets.topics.map((t) => (
              <NativeSelectOption key={t.slug} value={t.slug}>
                {t.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
        <label className={label}>
          Book
          <NativeSelect name="book" defaultValue={book ?? ""}>
            <NativeSelectOption value="">All books</NativeSelectOption>
            {facets.books.map((b) => (
              <NativeSelectOption key={b.book} value={b.book}>
                {bookName(b.book)}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
        <label className={label}>
          Sort
          <NativeSelect name="sort" defaultValue={sort ?? ""}>
            <NativeSelectOption value="">Best match</NativeSelectOption>
            <NativeSelectOption value="newest">Newest first</NativeSelectOption>
            <NativeSelectOption value="oldest">Oldest first</NativeSelectOption>
          </NativeSelect>
        </label>
        <Button type="submit" className="sm:col-span-3 lg:col-span-1">
          Search
        </Button>
      </form>

      <div className="space-y-6">
        <p
          role="status"
          className="flex min-h-11 flex-wrap items-center gap-x-4 text-sm text-muted-foreground"
        >
          <span>
            {list.total === 0
              ? "No sermons found."
              : `${list.total} ${list.total === 1 ? "sermon" : "sermons"}${filtered ? (list.total === 1 ? " matches" : " match") : ""}`}
            {list.reference !== null && ` · Passage: ${list.reference}`}
          </span>
          {filtered && (
            <Button asChild variant="link" className="px-0 text-link">
              <Link href="/sermons">Clear filters</Link>
            </Button>
          )}
        </p>

        {list.total === 0 && (
          <EmptyState
            framed
            icon={<SearchXIcon />}
            title={filtered ? "Nothing matches yet" : "No sermons yet"}
          >
            {filtered
              ? "Try fewer words, a wider passage (for example “Romans 8”), or clear the filters."
              : "New sermons will appear here as soon as they are published."}
          </EmptyState>
        )}

        {list.total > 0 && list.items.length === 0 && (
          <EmptyState
            framed
            icon={<SearchXIcon />}
            title="There is nothing on this page"
            action={
              <Button asChild variant="outline">
                <Link href={href({ q, topic, book, sort })}>
                  Go to the first page
                </Link>
              </Button>
            }
          />
        )}

        {list.items.length > 0 && <SermonGrid sermons={list.items} excerpt />}
      </div>

      <Pager
        page={page}
        pages={pages}
        href={(target) => href({ q, topic, book, sort, page: target })}
      />
    </PageMain>
  );
}
