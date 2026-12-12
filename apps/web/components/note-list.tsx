"use client";

import { BIBLE_BOOKS } from "@repo/content";
import type { StudyNoteListResponse } from "@repo/types";
import { scriptureLabel } from "@repo/ui/lib/scripture";
import Link from "next/link";
import { useState } from "react";
import { MemberState, secondaryButtonClass } from "@/components/member-state";
import { useMemberResource } from "@/lib/member-api";

const field =
  "rounded-md border bg-background px-3 py-2 text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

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
    <div className="space-y-5">
      <form
        key={cleared}
        role="search"
        aria-label="Search your notes"
        className="flex flex-wrap items-end gap-3"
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
        <label className="flex flex-col gap-1 text-sm font-medium">
          Words
          <input
            name="q"
            defaultValue={filters.q}
            maxLength={100}
            className={field}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Book
          <select name="book" defaultValue={filters.book} className={field}>
            <option value="">Any</option>
            {BIBLE_BOOKS.map((book) => (
              <option key={book.id} value={book.id}>
                {book.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Tag
          <input
            name="tag"
            list="note-tags"
            defaultValue={filters.tag}
            maxLength={30}
            className={field}
          />
          <datalist id="note-tags">
            {resource.status === "ready" &&
              resource.data.tags.map((tag) => <option key={tag} value={tag} />)}
          </datalist>
        </label>
        <button type="submit" className={secondaryButtonClass}>
          Search
        </button>
        {filtered && (
          <Link
            href="/account/notes"
            className="pb-2 text-sm underline"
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

      <MemberState resource={resource} onRetry={reload}>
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
              <ul className="space-y-3">
                {list.items.map((note) => (
                  <li
                    key={note.id}
                    className="relative space-y-1 rounded-xl border bg-card p-4 focus-within:ring-2 focus-within:ring-ring hover:bg-accent/40"
                  >
                    <h2 className="font-semibold">
                      <Link
                        href={`/account/notes/${note.id}`}
                        className="after:absolute after:inset-0 focus:outline-none"
                      >
                        {note.title}
                      </Link>
                    </h2>
                    {note.excerpt !== "" && (
                      <p className="text-sm">{note.excerpt}</p>
                    )}
                    <p className="text-sm text-muted-foreground">
                      {[
                        note.scripture.map(scriptureLabel).join(" · "),
                        note.tags.join(", "),
                      ]
                        .filter(Boolean)
                        .join(" — ")}
                    </p>
                  </li>
                ))}
              </ul>
              {pages > 1 && (
                <nav aria-label="Pagination" className="flex gap-2">
                  <button
                    type="button"
                    className={secondaryButtonClass}
                    disabled={page <= 1}
                    onClick={() => setPage(page - 1)}
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    className={secondaryButtonClass}
                    disabled={page >= pages}
                    onClick={() => setPage(page + 1)}
                  >
                    Next
                  </button>
                </nav>
              )}
            </div>
          );
        }}
      </MemberState>
    </div>
  );
}
