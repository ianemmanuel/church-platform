"use client";

import type { StudyNoteListResponse } from "@repo/types";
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
        <div className="space-y-2 text-sm">
          {items.length === 0 && (
            <p className="text-muted-foreground">You have no notes yet.</p>
          )}
          <ul className="space-y-1">
            {items.map((note) => (
              <li key={note.id}>
                <Link
                  href={`/account/notes/${note.id}`}
                  className="underline underline-offset-4"
                >
                  {note.title}
                </Link>
              </li>
            ))}
          </ul>
          <p className="flex gap-4">
            <Link href="/account/notes" className="font-medium underline">
              {total > 0 ? `All notes (${total})` : "Your notes"}
            </Link>
            <Link href="/account/notes/new" className="font-medium underline">
              New note
            </Link>
          </p>
        </div>
      )}
    </MemberState>
  );
}
