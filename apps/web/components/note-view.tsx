"use client";

import type { StudyNote } from "@repo/types";
import { MessageBody } from "@repo/ui/components/message-body";
import { scriptureLabel } from "@repo/ui/lib/scripture";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  buttonClass,
  ErrorText,
  MemberState,
  secondaryButtonClass,
} from "@/components/member-state";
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
    <MemberState resource={resource} onRetry={reload}>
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
          <article className="space-y-5">
            <h1 className="text-3xl font-semibold tracking-tight text-balance">
              {note.title}
            </h1>
            {note.scripture.length > 0 && (
              <p className="font-medium">
                {note.scripture.map(scriptureLabel).join(" · ")}
              </p>
            )}
            <NoteLinks sermon={note.sermon} plan={note.plan} />
            <MessageBody body={note.body} />
            {note.tags.length > 0 && (
              <p className="text-sm text-muted-foreground">
                Tags: {note.tags.join(", ")}
              </p>
            )}
            {error !== null && <ErrorText>{error}</ErrorText>}
            <div className="flex flex-wrap items-center gap-2 border-t pt-4">
              <button
                type="button"
                className={buttonClass}
                onClick={() => setEditing(true)}
              >
                Edit
              </button>
              {confirming ? (
                <>
                  <span className="text-sm">
                    Delete permanently? This cannot be undone.
                  </span>
                  <button
                    type="button"
                    className={secondaryButtonClass}
                    disabled={pending}
                    onClick={() => void remove()}
                  >
                    Delete note
                  </button>
                  <button
                    type="button"
                    className={secondaryButtonClass}
                    onClick={() => setConfirming(false)}
                  >
                    Keep it
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className={secondaryButtonClass}
                  onClick={() => setConfirming(true)}
                >
                  Delete…
                </button>
              )}
            </div>
          </article>
        )
      }
    </MemberState>
  );
}
