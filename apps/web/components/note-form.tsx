"use client";

import { NOTE_LIMITS, normalizeTags } from "@repo/content";
import type { StudyNote } from "@repo/types";
import { ScriptureEditor } from "@repo/ui/components/scripture-editor";
import {
  referenceFromRow,
  rowFromReference,
  scriptureRowsError,
} from "@repo/ui/lib/scripture-rows";
import { useState } from "react";
import {
  buttonClass,
  ErrorText,
  secondaryButtonClass,
} from "@/components/member-state";
import { useMemberAction } from "@/lib/member-api";

const field =
  "rounded-md border bg-background px-3 py-2 text-base focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

/** What a new note is about, from the page the member came from. */
export interface NoteContext {
  sermon?: { slug: string; title: string } | undefined;
  plan?: { slug: string; title: string; day: number | null } | undefined;
}

export function NoteForm({
  note,
  context = {},
  onSaved,
  onCancel,
}: {
  note: StudyNote | null;
  context?: NoteContext;
  onSaved: (note: StudyNote) => void;
  onCancel?: () => void;
}) {
  const [title, setTitle] = useState(note?.title ?? "");
  const [body, setBody] = useState(note?.body ?? "");
  const [tags, setTags] = useState(note?.tags.join(", ") ?? "");
  const [rows, setRows] = useState(
    () => note?.scripture.map(rowFromReference) ?? [],
  );
  // Links are only sent when the member changes them.
  const [keepSermon, setKeepSermon] = useState(true);
  const [keepPlan, setKeepPlan] = useState(true);
  const { run, pending, error, setError } = useMemberAction();

  const sermonLabel = note
    ? note.sermon &&
      (note.sermon.available ? note.sermon.title : "an unavailable sermon")
    : context.sermon?.title;
  const planLabel = note
    ? note.plan &&
      (note.plan.available
        ? `${note.plan.title}${note.plan.day === null ? "" : `, day ${note.plan.day}`}`
        : "an unavailable plan")
    : context.plan &&
      `${context.plan.title}${context.plan.day === null ? "" : `, day ${context.plan.day}`}`;

  async function save() {
    const problem = scriptureRowsError(rows, NOTE_LIMITS.references);
    if (problem !== null) return setError(problem);
    const parsed = normalizeTags(tags.split(","));
    if (!parsed.ok) return setError(parsed.message);
    const fields = {
      title,
      body,
      tags: parsed.tags,
      scripture: rows.map(referenceFromRow),
    };
    const result = note
      ? await run<StudyNote>("PATCH", `/v1/public/notes/${note.id}`, {
          ...fields,
          expectedVersion: note.version,
          ...(keepSermon ? {} : { sermonSlug: null }),
          ...(keepPlan ? {} : { planSlug: null }),
        })
      : await run<StudyNote>("POST", "/v1/public/notes", {
          ...fields,
          ...(keepSermon && context.sermon
            ? { sermonSlug: context.sermon.slug }
            : {}),
          ...(keepPlan && context.plan
            ? {
                planSlug: context.plan.slug,
                planDay: context.plan.day,
              }
            : {}),
        });
    if (result) onSaved(result.data);
  }

  const link = (label: string, what: string, remove: () => void) => (
    <p className="flex flex-wrap items-center gap-2 text-sm">
      <span>
        {what}: <strong className="font-medium">{label}</strong>
      </span>
      <button type="button" className={secondaryButtonClass} onClick={remove}>
        Remove link
      </button>
    </p>
  );

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      {keepSermon &&
        sermonLabel &&
        link(sermonLabel, "Sermon", () => setKeepSermon(false))}
      {keepPlan &&
        planLabel &&
        link(planLabel, "Reading plan", () => setKeepPlan(false))}
      <label className="flex flex-col gap-1 text-sm font-medium">
        Title
        <input
          className={field}
          value={title}
          required
          maxLength={NOTE_LIMITS.title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Note
        <textarea
          className={`${field} min-h-60`}
          value={body}
          maxLength={NOTE_LIMITS.body}
          onChange={(e) => setBody(e.target.value)}
        />
      </label>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Scripture</legend>
        <ScriptureEditor
          rows={rows}
          max={NOTE_LIMITS.references}
          disabled={pending}
          onChange={setRows}
        />
      </fieldset>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Tags (separated by commas)
        <input
          className={field}
          value={tags}
          maxLength={400}
          onChange={(e) => setTags(e.target.value)}
        />
      </label>
      {error !== null && <ErrorText>{error}</ErrorText>}
      <div className="flex gap-2">
        <button type="submit" className={buttonClass} disabled={pending}>
          {pending ? "Saving…" : "Save note"}
        </button>
        {onCancel && (
          <button
            type="button"
            className={secondaryButtonClass}
            onClick={onCancel}
          >
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
