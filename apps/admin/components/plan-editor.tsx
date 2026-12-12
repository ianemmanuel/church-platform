"use client";

import { PLAN_LIMITS } from "@repo/content";
import type { AdminPlanDetail, ReadingPlanAction } from "@repo/types";
import { ScriptureEditor } from "@repo/ui/components/scripture-editor";
import { scriptureLabel } from "@repo/ui/lib/scripture";
import {
  referenceFromRow,
  rowFromReference,
  scriptureRowsError,
  type ScriptureRow,
} from "@repo/ui/lib/scripture-rows";
import { useRouter } from "next/navigation";
import { useUnsavedWarning } from "@repo/ui/hooks/use-unsaved-warning";
import { useState, useTransition } from "react";
import {
  createPlanAction,
  savePlanAction,
  transitionPlanAction,
  type PlanActionResult,
} from "@/app/(protected)/plans/actions";
import {
  Badge,
  buttonClass,
  Card,
  inputClass,
  secondaryButtonClass,
} from "@/components/admin-ui";

interface Day {
  key: number;
  title: string;
  reflection: string;
  sermonId: string;
  rows: ScriptureRow[];
}

const ACTION_LABELS: Record<ReadingPlanAction, string> = {
  publish: "Publish",
  unpublish: "Unpublish",
  archive: "Archive",
};

const daysOf = (plan: AdminPlanDetail | null): Day[] =>
  (plan?.days ?? []).map((d) => ({
    key: d.number,
    title: d.title ?? "",
    reflection: d.reflection ?? "",
    sermonId: d.sermonId ?? "",
    rows: d.references.map(rowFromReference),
  }));

const summary = (day: Day): string => {
  if (day.rows.length === 0) return "no readings yet";
  if (scriptureRowsError(day.rows, PLAN_LIMITS.referencesPerDay) !== null) {
    return "needs attention";
  }
  return day.rows
    .map((row) => scriptureLabel(referenceFromRow(row)))
    .join(" · ");
};

export function PlanEditor({
  initial,
  sermons,
}: {
  initial: AdminPlanDetail | null;
  sermons: { id: string; title: string }[];
}) {
  const router = useRouter();
  const [plan, setPlan] = useState(initial);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [days, setDays] = useState<Day[]>(() => daysOf(initial));
  const [nextKey, setNextKey] = useState((initial?.days.length ?? 0) + 1);
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState<{ error: boolean; text: string }>();
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [pending, startTransition] = useTransition();

  useUnsavedWarning(dirty);
  const frozen = plan?.structureFrozen ?? false;
  const readOnly = plan !== null && !plan.canEdit;

  const changed = () => {
    setDirty(true);
    setStatus(undefined);
  };
  const update = (key: number, patch: Partial<Day>) => {
    setDays((all) => all.map((d) => (d.key === key ? { ...d, ...patch } : d)));
    changed();
  };
  const move = (index: number, by: -1 | 1) => {
    setDays((all) => {
      const next = [...all];
      const [day] = next.splice(index, 1);
      next.splice(index + by, 0, day as Day);
      return next;
    });
    changed();
  };
  const addDay = () => {
    setDays((all) => [
      ...all,
      { key: nextKey, title: "", reflection: "", sermonId: "", rows: [] },
    ]);
    setNextKey(nextKey + 1);
    changed();
  };

  function apply(result: PlanActionResult, done: string) {
    if (!result.ok) {
      setStatus({ error: true, text: result.message });
      return;
    }
    setPlan(result.data);
    setTitle(result.data.title);
    setDescription(result.data.description);
    setDays(daysOf(result.data));
    setNextKey(result.data.days.length + 1);
    setDirty(false);
    setStatus({ error: false, text: done });
  }

  function save() {
    for (const [index, day] of days.entries()) {
      const problem = scriptureRowsError(
        day.rows,
        PLAN_LIMITS.referencesPerDay,
      );
      if (problem !== null) {
        setStatus({ error: true, text: `Day ${index + 1}. ${problem}` });
        return;
      }
    }
    const input = {
      title,
      description,
      days: days.map((d) => ({
        title: d.title,
        reflection: d.reflection,
        sermonId: d.sermonId === "" ? null : d.sermonId,
        references: d.rows.map(referenceFromRow),
      })),
    };
    startTransition(async () => {
      if (plan === null) {
        const result = await createPlanAction(input);
        if (result.ok) router.replace(`/plans/${result.data.id}`);
        else setStatus({ error: true, text: result.message });
      } else {
        apply(await savePlanAction(plan.id, plan.version, input), "Saved.");
      }
    });
  }

  function transition(action: ReadingPlanAction) {
    if (plan === null) return;
    startTransition(async () => {
      apply(
        await transitionPlanAction(plan.id, plan.version, action),
        `${ACTION_LABELS[action]} complete.`,
      );
      setConfirmArchive(false);
    });
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      {/* Nothing typed during a save could be kept, so nothing can be typed. */}
      <fieldset disabled={pending} className="space-y-6">
        {plan !== null && (
          <Card title="Publication">
            <p className="flex items-center gap-2 text-sm">
              <Badge>{plan.status.toLowerCase()}</Badge>
              {plan.structureFrozen &&
                "Published once: the number and order of days are fixed."}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {plan.actions.map((action) =>
                action === "archive" && !confirmArchive ? (
                  <button
                    key={action}
                    type="button"
                    className={secondaryButtonClass}
                    disabled={pending || dirty}
                    onClick={() => setConfirmArchive(true)}
                  >
                    Archive…
                  </button>
                ) : (
                  <button
                    key={action}
                    type="button"
                    className={secondaryButtonClass}
                    disabled={pending || dirty}
                    onClick={() => transition(action)}
                  >
                    {action === "archive"
                      ? "Confirm: archive permanently"
                      : ACTION_LABELS[action]}
                  </button>
                ),
              )}
              {dirty && (
                <span className="text-xs text-muted-foreground">
                  Save your changes first.
                </span>
              )}
            </div>
          </Card>
        )}

        <Card title="Plan">
          <label className="flex flex-col gap-1 text-sm font-medium">
            Title
            <input
              className={inputClass}
              value={title}
              required
              maxLength={PLAN_LIMITS.title}
              disabled={readOnly}
              onChange={(e) => {
                setTitle(e.target.value);
                changed();
              }}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Description
            <textarea
              className={inputClass}
              rows={4}
              value={description}
              maxLength={PLAN_LIMITS.description}
              disabled={readOnly}
              onChange={(e) => {
                setDescription(e.target.value);
                changed();
              }}
            />
          </label>
        </Card>

        <Card title={`Days (${days.length})`}>
          {days.map((day, index) => (
            <details key={day.key} className="rounded-lg border p-3">
              <summary className="cursor-pointer text-sm font-medium">
                Day {index + 1}
                {day.title !== "" && `: ${day.title}`}{" "}
                <span className="font-normal text-muted-foreground">
                  — {summary(day)}
                </span>
              </summary>
              <div className="space-y-3 pt-3">
                <label className="flex flex-col gap-1 text-xs font-medium">
                  Heading (optional)
                  <input
                    className={inputClass}
                    value={day.title}
                    maxLength={PLAN_LIMITS.dayTitle}
                    disabled={readOnly}
                    onChange={(e) => update(day.key, { title: e.target.value })}
                  />
                </label>
                <ScriptureEditor
                  rows={day.rows}
                  max={PLAN_LIMITS.referencesPerDay}
                  disabled={readOnly}
                  onChange={(rows) => update(day.key, { rows })}
                />
                <label className="flex flex-col gap-1 text-xs font-medium">
                  Reflection (optional)
                  <textarea
                    className={inputClass}
                    rows={3}
                    value={day.reflection}
                    maxLength={PLAN_LIMITS.reflection}
                    disabled={readOnly}
                    onChange={(e) =>
                      update(day.key, { reflection: e.target.value })
                    }
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs font-medium">
                  Related sermon (optional)
                  <select
                    className={inputClass}
                    value={day.sermonId}
                    disabled={readOnly}
                    onChange={(e) =>
                      update(day.key, { sermonId: e.target.value })
                    }
                  >
                    <option value="">None</option>
                    {day.sermonId !== "" &&
                      !sermons.some((s) => s.id === day.sermonId) && (
                        <option value={day.sermonId}>
                          A sermon that is not published now
                        </option>
                      )}
                    {sermons.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title}
                      </option>
                    ))}
                  </select>
                </label>
                {!frozen && !readOnly && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className={secondaryButtonClass}
                      disabled={index === 0}
                      onClick={() => move(index, -1)}
                    >
                      Move up
                    </button>
                    <button
                      type="button"
                      className={secondaryButtonClass}
                      disabled={index === days.length - 1}
                      onClick={() => move(index, 1)}
                    >
                      Move down
                    </button>
                    <button
                      type="button"
                      className={secondaryButtonClass}
                      onClick={() => {
                        setDays((all) => all.filter((d) => d.key !== day.key));
                        changed();
                      }}
                    >
                      Remove day {index + 1}
                    </button>
                  </div>
                )}
              </div>
            </details>
          ))}
          {!frozen && !readOnly && (
            <button
              type="button"
              className={secondaryButtonClass}
              disabled={days.length >= PLAN_LIMITS.days}
              onClick={addDay}
            >
              Add day
            </button>
          )}
        </Card>

        {status !== undefined && (
          <p
            role={status.error ? "alert" : "status"}
            className={
              status.error ? "text-sm text-destructive" : "text-sm font-medium"
            }
          >
            {status.text}
          </p>
        )}
        {!readOnly && (
          <button type="submit" className={buttonClass} disabled={pending}>
            {pending ? "Working…" : plan === null ? "Create draft" : "Save"}
          </button>
        )}
      </fieldset>
    </form>
  );
}
