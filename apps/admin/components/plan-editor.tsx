"use client";

import { PLAN_LIMITS } from "@repo/content";
import type { AdminPlanDetail, ReadingPlanAction } from "@repo/types";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@repo/ui/components/alert-dialog";
import { Button } from "@repo/ui/components/button";
import { Input } from "@repo/ui/components/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@repo/ui/components/native-select";
import { ScriptureEditor } from "@repo/ui/components/scripture-editor";
import { toast } from "@repo/ui/components/sonner";
import { Spinner } from "@repo/ui/components/spinner";
import { Textarea } from "@repo/ui/components/textarea";
import { scriptureLabel } from "@repo/ui/lib/scripture";
import {
  referenceFromRow,
  rowFromReference,
  scriptureRowsError,
  type ScriptureRow,
} from "@repo/ui/lib/scripture-rows";
import {
  ArchiveIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  CalendarDaysIcon,
  ChevronDownIcon,
  EyeOffIcon,
  GlobeIcon,
  PlusIcon,
  Trash2Icon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useUnsavedWarning } from "@repo/ui/hooks/use-unsaved-warning";
import { EmptyState } from "@repo/ui/components/empty-state";
import { Fragment, useState, useTransition } from "react";
import {
  createPlanAction,
  savePlanAction,
  transitionPlanAction,
  type PlanActionResult,
} from "@/app/(protected)/plans/actions";
import { Card, Notice } from "@/components/admin-ui";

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

const DONE: Record<ReadingPlanAction, string> = {
  publish: "Reading plan published.",
  unpublish: "Reading plan unpublished.",
  archive: "Reading plan archived.",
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
    toast.success(done);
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
        DONE[action],
      );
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
      <fieldset disabled={pending} className="max-w-4xl space-y-5">
        {plan !== null && (
          <Card title="Publication">
            <p className="text-sm text-muted-foreground">
              {plan.structureFrozen
                ? "It has been published, so the number and order of days are fixed. You can still correct wording."
                : "Once published, the number and order of days are fixed."}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {plan.actions.map((action) =>
                action === "archive" ? (
                  <Fragment key={action}>
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button
                          type="button"
                          variant="outline"
                          disabled={pending || dirty}
                        >
                          <ArchiveIcon aria-hidden />
                          Archive
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>
                            Archive this reading plan?
                          </AlertDialogTitle>
                          <AlertDialogDescription>
                            It leaves the public site and cannot be changed
                            again. Members who started it keep their progress.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancel</AlertDialogCancel>
                          <AlertDialogAction
                            variant="destructive"
                            onClick={() => transition("archive")}
                          >
                            Archive for good
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </Fragment>
                ) : (
                  <Button
                    key={action}
                    type="button"
                    variant={action === "publish" ? "default" : "outline"}
                    disabled={pending || dirty}
                    onClick={() => transition(action)}
                  >
                    {action === "publish" ? (
                      <GlobeIcon aria-hidden />
                    ) : (
                      <EyeOffIcon aria-hidden />
                    )}
                    {ACTION_LABELS[action]}
                  </Button>
                ),
              )}
              {dirty && (
                <span className="text-sm text-muted-foreground">
                  Save your changes first.
                </span>
              )}
            </div>
          </Card>
        )}

        <Card title="Plan">
          <label className="flex flex-col gap-2 text-sm font-medium">
            Title
            <Input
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
          <label className="flex flex-col gap-2 text-sm font-medium">
            Description
            <Textarea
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
          {days.length === 0 && (
            <EmptyState icon={<CalendarDaysIcon />} title="No days yet">
              Add the first day, then choose its readings.
            </EmptyState>
          )}
          {days.map((day, index) => (
            <details
              key={day.key}
              className="group rounded-lg border open:shadow-resting"
            >
              <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-lg px-4 text-sm outline-none hover:bg-muted/60 focus-visible:ring-[3px] focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                <span
                  aria-hidden
                  className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted font-semibold tabular-nums"
                >
                  {index + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">
                    Day {index + 1}
                    {day.title !== "" && `: ${day.title}`}
                  </span>
                  <span className="block truncate text-muted-foreground">
                    {summary(day)}
                  </span>
                </span>
                <ChevronDownIcon
                  aria-hidden
                  className="size-4 text-muted-foreground transition-transform duration-(--duration-base) group-open:rotate-180"
                />
              </summary>
              <div className="space-y-5 border-t p-4 sm:p-5">
                <label className="flex flex-col gap-2 text-sm font-medium">
                  Heading (optional)
                  <Input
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
                <label className="flex flex-col gap-2 text-sm font-medium">
                  Reflection (optional)
                  <Textarea
                    rows={3}
                    value={day.reflection}
                    maxLength={PLAN_LIMITS.reflection}
                    disabled={readOnly}
                    onChange={(e) =>
                      update(day.key, { reflection: e.target.value })
                    }
                  />
                </label>
                <label className="flex flex-col gap-2 text-sm font-medium">
                  Related sermon (optional)
                  <NativeSelect
                    value={day.sermonId}
                    disabled={readOnly}
                    onChange={(e) =>
                      update(day.key, { sermonId: e.target.value })
                    }
                  >
                    <NativeSelectOption value="">None</NativeSelectOption>
                    {day.sermonId !== "" &&
                      !sermons.some((s) => s.id === day.sermonId) && (
                        <NativeSelectOption value={day.sermonId}>
                          A sermon that is not published now
                        </NativeSelectOption>
                      )}
                    {sermons.map((s) => (
                      <NativeSelectOption key={s.id} value={s.id}>
                        {s.title}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </label>
                {!frozen && !readOnly && (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={index === 0}
                      onClick={() => move(index, -1)}
                    >
                      <ArrowUpIcon aria-hidden />
                      Move up
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={index === days.length - 1}
                      onClick={() => move(index, 1)}
                    >
                      <ArrowDownIcon aria-hidden />
                      Move down
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setDays((all) => all.filter((d) => d.key !== day.key));
                        changed();
                      }}
                    >
                      <Trash2Icon aria-hidden />
                      Remove day {index + 1}
                    </Button>
                  </div>
                )}
              </div>
            </details>
          ))}
          {!frozen && !readOnly && (
            <Button
              type="button"
              variant="outline"
              disabled={days.length >= PLAN_LIMITS.days}
              onClick={addDay}
            >
              <PlusIcon aria-hidden />
              Add day
            </Button>
          )}
        </Card>

        {status?.error === true && (
          <Notice tone="destructive">{status.text}</Notice>
        )}
        {!readOnly && (
          <div className="sticky bottom-0 z-20 -mx-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t bg-card/95 px-4 py-3 backdrop-blur-md sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
            <Button type="submit" disabled={pending}>
              {pending && <Spinner aria-hidden />}
              {pending ? "Working…" : plan === null ? "Create draft" : "Save"}
            </Button>
            <span role="status" className="text-sm text-muted-foreground">
              {dirty ? "Unsaved changes" : (status?.text ?? "")}
            </span>
          </div>
        )}
      </fieldset>
    </form>
  );
}
