"use client";

import {
  BIBLE_BOOKS,
  MAX_REFERENCES_PER_MESSAGE,
  parseScriptureQuery,
  referencesFromQuery,
} from "@repo/content";
import { useState } from "react";
import { rowFromReference, type ScriptureRow } from "../lib/scripture-rows";

const control =
  "rounded-md border bg-background px-3 py-1.5 text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";
const button =
  "rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50";
const number = `${control} w-20`;

/** A list of structured Scripture references, used by both applications. */
export function ScriptureEditor({
  rows,
  onChange,
  disabled = false,
  max = MAX_REFERENCES_PER_MESSAGE,
}: {
  rows: ScriptureRow[];
  onChange: (rows: ScriptureRow[]) => void;
  disabled?: boolean;
  max?: number;
}) {
  const update = (index: number, patch: Partial<ScriptureRow>) =>
    onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  function addTyped() {
    const query = parseScriptureQuery(typed);
    if (query === null) {
      setProblem("Not recognised. Try “John 3:16” or “Psalm 1-3”.");
      return;
    }
    const added = referencesFromQuery(query).map(rowFromReference);
    if (rows.length + added.length > max) {
      setProblem(`At most ${max} references.`);
      return;
    }
    onChange([...rows, ...added]);
    setTyped("");
    setProblem(null);
  }

  return (
    <div className="space-y-3">
      {rows.length === 0 && (
        <p className="text-sm text-muted-foreground">
          No Scripture references yet.
        </p>
      )}
      {rows.map((row, index) => (
        <fieldset
          key={index}
          className="flex flex-wrap items-end gap-2"
          disabled={disabled}
        >
          <legend className="sr-only">Reference {index + 1}</legend>
          <label className="flex flex-col gap-1 text-xs font-medium">
            Book
            <select
              className={control}
              value={row.book}
              onChange={(e) => update(index, { book: e.target.value })}
            >
              {BIBLE_BOOKS.map((book) => (
                <option key={book.id} value={book.id}>
                  {book.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium">
            Chapter
            <input
              className={number}
              inputMode="numeric"
              value={row.chapter}
              onChange={(e) => update(index, { chapter: e.target.value })}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium">
            From verse
            <input
              className={number}
              inputMode="numeric"
              value={row.verseStart}
              onChange={(e) => update(index, { verseStart: e.target.value })}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium">
            To verse
            <input
              className={number}
              inputMode="numeric"
              value={row.verseEnd}
              onChange={(e) => update(index, { verseEnd: e.target.value })}
            />
          </label>
          <button
            type="button"
            className={button}
            aria-label={`Remove reference ${index + 1}`}
            onClick={() => onChange(rows.filter((_, i) => i !== index))}
          >
            Remove
          </button>
        </fieldset>
      ))}
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-xs font-medium">
          Type a reference
          <input
            className={control}
            value={typed}
            disabled={disabled}
            placeholder="John 3:16"
            maxLength={60}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              addTyped();
            }}
          />
        </label>
        <button
          type="button"
          className={button}
          disabled={disabled || typed.trim() === ""}
          onClick={addTyped}
        >
          Add
        </button>
      </div>
      {problem !== null && (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      )}
      <button
        type="button"
        className={button}
        disabled={disabled || rows.length >= max}
        onClick={() =>
          onChange([
            ...rows,
            { book: "JHN", chapter: "1", verseStart: "", verseEnd: "" },
          ])
        }
      >
        Choose from the list
      </button>
    </div>
  );
}
