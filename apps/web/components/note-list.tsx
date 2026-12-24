"use client";

import { BIBLE_BOOKS } from "@repo/content";
import type { StudyNoteListResponse } from "@repo/types";
import { scriptureLabel } from "@repo/ui/lib/scripture";
import { Button } from "@repo/ui/components/button";
import { Input } from "@repo/ui/components/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@repo/ui/components/native-select";
import { Skeleton } from "@repo/ui/components/skeleton";
import { EmptyState } from "@repo/ui/components/empty-state";
import { linkClass } from "@repo/ui/components/links";
import { NotebookPenIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { MemberState } from "@/components/member-state";
import { useMemberResource } from "@/lib/member-api";

export type NoteFilters = {
  q?: string;
  book?: string;
  tag?: string;
  sermon?: string;
  plan?: string;
};

/** The member's notes. Filters stay in memory: note searches are private. */
export function NoteList({ initial }: { initial: NoteFilters }) {
  const [filters, setFilters] = useState(initial);
  const [page, setPage] = useState(1);
  // The inputs are uncontrolled: a new key is what empties them.
  const [cleared, setCleared] = useState(0);
  const query = new URLSearchParams({ page: String(page) });
  for (const [key, value] of Object.entries(filters)) {
    if (value) query.set(key, value);
  }
  const { resource, reload } = useMemberResource<StudyNoteListResponse>(
    `/v1/public/notes?${query.toString()}`,
  );
  const filtered = Object.values(filters).some(Boolean);

  return (
    <div className="space-y-7">
      <form
        key={cleared}
        role="search"
        aria-label="Search your notes"
        className="grid gap-4 rounded-xl border bg-ivory p-4 sm:grid-cols-[1.4fr_1fr_1fr_auto_auto] sm:items-end sm:p-5"
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          const value = (name: string) => {
            const entry = data.get(name);
            return typeof entry === "string" ? entry.trim() : "";
          };
          setFilters({
            q: value("q"),
            book: value("book"),
            tag: value("tag"),
          });
          setPage(1);
        }}
      >
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Words
          <Input name="q" defaultValue={filters.q} maxLength={100} />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Book
          <NativeSelect name="book" defaultValue={filters.book}>
            <NativeSelectOption value="">Any</NativeSelectOption>
            {BIBLE_BOOKS.map((book) => (
              <NativeSelectOption key={book.id} value={book.id}>
                {book.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Tag
          <Input
            name="tag"
            list="note-tags"
            defaultValue={filters.tag}
            maxLength={30}
          />
          <datalist id="note-tags">
            {resource.status === "ready" &&
              resource.data.tags.map((tag) => <option key={tag} value={tag} />)}
          </datalist>
        </label>
        <Button type="submit" variant="outline">
          Search
        </Button>
        {filtered && (
          <Link
            href="/account/notes"
            className={`inline-flex min-h-11 items-center text-sm md:min-h-9.5 ${linkClass}`}
            onClick={() => {
              setFilters({});
              setPage(1);
              setCleared((n) => n + 1);
            }}
          >
            Clear
          </Link>
        )}
      </form>

      {(filters.sermon || filters.plan) && (
        <p className="text-sm">
          Showing notes linked to one{" "}
          {filters.sermon ? "sermon" : "reading plan"}.
        </p>
      )}

      <MemberState
        resource={resource}
        onRetry={reload}
        skeleton={
          <div className="space-y-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-28 rounded-xl" />
            ))}
          </div>
        }
      >
        {(list) => {
          const pages = Math.max(1, Math.ceil(list.total / list.pageSize));
          return (
            <div className="space-y-4">
              <p aria-live="polite" className="text-sm text-muted-foreground">
                {list.total === 0
                  ? filtered
                    ? "No notes match."
                    : "You have no notes yet."
                  : `${list.total} ${list.total === 1 ? "note" : "notes"}`}
              </p>
              {list.total === 0 && (
                <EmptyState
                  framed
                  icon={<NotebookPenIcon />}
                  title={filtered ? "Nothing matches" : "Your first note"}
                >
                  {filtered
                    ? "Try fewer words, another book or another tag."
                    : "Write down what you are learning. Only you can see it."}
                </EmptyState>
              )}
              <ul className="space-y-3">
                {list.items.map((note) => (
                  <li
                    key={note.id}
                    className="relative space-y-1.5 rounded-xl border bg-card p-5 shadow-resting transition-shadow duration-(--duration-slow) focus-within:ring-[3px] focus-within:ring-ring hover:shadow-raised"
                  >
                    <h2 className="font-serif text-xl font-medium tracking-tight">
                      <Link
                        href={`/account/notes/${note.id}`}
                        className="after:absolute after:inset-0 focus:outline-none"
                      >
                        {note.title}
                      </Link>
                    </h2>
                    {note.excerpt !== "" && (
                      <p className="line-clamp-2 text-sm leading-relaxed text-muted-foreground">
                        {note.excerpt}
                      </p>
                    )}
                    <p className="text-sm font-medium text-gold-strong empty:hidden">
                      {[
                        note.scripture.map(scriptureLabel).join(" · "),
                        note.tags.join(", "),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </li>
                ))}
              </ul>
              {pages > 1 && (
                <nav aria-label="Pagination" className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={page <= 1}
                    onClick={() => setPage(page - 1)}
                  >
                    Previous
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={page >= pages}
                    onClick={() => setPage(page + 1)}
                  >
                    Next
                  </Button>
                </nav>
              )}
            </div>
          );
        }}
      </MemberState>
    </div>
  );
}
