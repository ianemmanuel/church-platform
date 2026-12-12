/** Reading-plan limits and publication workflow (pure). */

export const PLAN_LIMITS = {
  title: 120,
  description: 2000,
  days: 366,
  dayTitle: 120,
  reflection: 1000,
  referencesPerDay: 10,
} as const;

export type PlanStatus = "DRAFT" | "PUBLISHED" | "UNPUBLISHED" | "ARCHIVED";
export type PlanAction = "publish" | "unpublish" | "archive";

/** The status an action leads to, or null when it is not allowed. */
export function planTransition(
  status: PlanStatus,
  action: PlanAction,
): PlanStatus | null {
  switch (action) {
    case "publish":
      return status === "DRAFT" || status === "UNPUBLISHED"
        ? "PUBLISHED"
        : null;
    case "unpublish":
      return status === "PUBLISHED" ? "UNPUBLISHED" : null;
    case "archive":
      return status === "ARCHIVED" ? null : "ARCHIVED";
  }
}

export const planActions = (status: PlanStatus): PlanAction[] =>
  (["publish", "unpublish", "archive"] as const).filter(
    (action) => planTransition(status, action) !== null,
  );

export const isPlanAction = (value: unknown): value is PlanAction =>
  value === "publish" || value === "unpublish" || value === "archive";

/** The first day not yet completed, or null when all are done. */
export function nextPlanDay(
  dayCount: number,
  completed: readonly number[],
): number | null {
  const done = new Set(completed);
  for (let day = 1; day <= dayCount; day += 1) {
    if (!done.has(day)) return day;
  }
  return null;
}
