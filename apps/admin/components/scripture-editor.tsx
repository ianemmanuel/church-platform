"use client";

import { BIBLE_BOOKS } from "@repo/content";
import { inputClass, secondaryButtonClass } from "@/components/admin-ui";
import type { ScriptureRow } from "@/lib/message-form";

const number = `${inputClass} w-20`;

export function ScriptureEditor({
  rows,
  onChange,
  disabled,
}: {
  rows: ScriptureRow[];
  onChange: (rows: ScriptureRow[]) => void;
  disabled: boolean;
}) {
  const update = (index: number, patch: Partial<ScriptureRow>) =>
    onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));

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
              className={inputClass}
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
            className={secondaryButtonClass}
            onClick={() => onChange(rows.filter((_, i) => i !== index))}
          >
            Remove
          </button>
        </fieldset>
      ))}
      <button
        type="button"
        className={secondaryButtonClass}
        disabled={disabled || rows.length >= 20}
        onClick={() =>
          onChange([
            ...rows,
            { book: "JHN", chapter: "1", verseStart: "", verseEnd: "" },
          ])
        }
      >
        Add reference
      </button>
    </div>
  );
}
