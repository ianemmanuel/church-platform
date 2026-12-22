"use client";

import type { StudyNote } from "@repo/types";
import { Button } from "@repo/ui/components/button";
import { MessageBody } from "@repo/ui/components/message-body";
import { Skeleton } from "@repo/ui/components/skeleton";
import { scriptureLabel } from "@repo/ui/lib/scripture";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ErrorText, MemberState } from "@/components/member-state";
import { NoteForm } from "@/components/note-form";
import { NoteLinks } from "@/components/note-links";
import { useMemberAction, useMemberResource } from "@/lib/member-api";

export function NoteView({ id }: { id: string }) {
  const { resource, reload, setData } = useMemberResource<StudyNote>(
    `/v1/public/notes/${id}`,
  );
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const { run, pending, error } = useMemberAction();
  const router = useRouter();

  async function remove() {
    if (await run("DELETE", `/v1/public/notes/${id}`)) {
      router.replace("/account/notes");
    }
  }

  return (
    <MemberState
      resource={resource}
      onRetry={reload}
      skeleton={
        <div className="space-y-6">
          <Skeleton className="h-12 w-3/4" />
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-48 rounded-xl" />
        </div>
      }
    >
      {(note) =>
        editing ? (
          <NoteForm
            note={note}
            onLatest={setData}
            onCancel={() => setEditing(false)}
            onSaved={(saved) => {
              setData(saved);
              setEditing(false);
            }}
          />
        ) : (
          <article className="space-y-6">
            <h1 className="font-serif text-4xl leading-[1.1] font-medium tracking-tight text-balance sm:text-5xl">
              {note.title}
            </h1>
            {note.scripture.length > 0 && (
              <p className="font-medium text-gold-strong">
                {note.scripture.map(scriptureLabel).join(", ")}
              </p>
            )}
            <NoteLinks sermon={note.sermon} plan={note.plan} />
            <div className="max-w-[39rem]">
              <MessageBody body={note.body} />
            </div>
            {note.tags.length > 0 && (
              <p className="text-sm text-muted-foreground">
                Tags: {note.tags.join(", ")}
              </p>
            )}
            {error !== null && <ErrorText>{error}</ErrorText>}
            <div className="flex flex-wrap items-center gap-2 border-t pt-6">
              <Button type="button" onClick={() => setEditing(true)}>
                Edit
              </Button>
              {confirming ? (
                <>
                  <span className="text-sm">
                    Delete permanently? This cannot be undone.
                  </span>
                  <Button
                    type="button"
                    variant="destructive"
                    disabled={pending}
                    onClick={() => void remove()}
                  >
                    Delete note
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setConfirming(false)}
                  >
                    Keep it
                  </Button>
                </>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setConfirming(true)}
                >
                  Delete…
                </Button>
              )}
            </div>
          </article>
        )
      }
    </MemberState>
  );
}
