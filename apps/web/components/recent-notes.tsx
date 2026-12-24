"use client";

import type { StudyNoteListResponse } from "@repo/types";
import { Button } from "@repo/ui/components/button";
import { EmptyState } from "@repo/ui/components/empty-state";
import { NotebookPenIcon } from "lucide-react";
import Link from "next/link";
import { MemberState } from "@/components/member-state";
import { useMemberResource } from "@/lib/member-api";

export function RecentNotes() {
  const { resource, reload } = useMemberResource<StudyNoteListResponse>(
    "/v1/public/notes?pageSize=3",
  );
  return (
    <MemberState resource={resource} onRetry={reload}>
      {({ items, total }) => (
        <div className="space-y-4">
          {items.length === 0 ? (
            <EmptyState framed icon={<NotebookPenIcon />} title="No notes yet">
              You have no notes yet. Only you can see what you write.
            </EmptyState>
          ) : (
            <ul className="divide-y overflow-hidden rounded-xl border bg-card shadow-resting">
              {items.map((note) => (
                <li key={note.id}>
                  <Link
                    href={`/account/notes/${note.id}`}
                    className="flex min-h-14 items-center gap-3 px-5 font-medium outline-none hover:bg-ivory focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-inset"
                  >
                    <NotebookPenIcon
                      aria-hidden
                      className="size-4.5 shrink-0 text-gold"
                    />
                    <span className="truncate">{note.title}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <p className="flex flex-wrap gap-3">
            <Button asChild>
              <Link href="/account/notes/new">New note</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/account/notes">
                {total > 0 ? `All notes (${total})` : "Your notes"}
              </Link>
            </Button>
          </p>
        </div>
      )}
    </MemberState>
  );
}
