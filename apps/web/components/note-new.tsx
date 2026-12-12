"use client";

import { useRouter } from "next/navigation";
import { NoteForm, type NoteContext } from "@/components/note-form";

export function NewNote({ context }: { context: NoteContext }) {
  const router = useRouter();
  return (
    <NoteForm
      note={null}
      context={context}
      onSaved={(note) => router.replace(`/account/notes/${note.id}`)}
    />
  );
}
