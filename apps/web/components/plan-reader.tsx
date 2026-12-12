"use client";

import { nextPlanDay } from "@repo/content";
import type { MemberPlan, PlanDayDto } from "@repo/types";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  buttonClass,
  ErrorText,
  MemberState,
  secondaryButtonClass,
} from "@/components/member-state";
import { dayHeading, PlanDayBody } from "@/components/plan-day";
import { useMemberAction, useMemberResource } from "@/lib/member-api";

/** A member's progress through one plan. */
export function PlanReader({ slug }: { slug: string }) {
  const { resource, reload, setData } = useMemberResource<MemberPlan>(
    `/v1/public/plans/${slug}`,
  );
  const { run, pending, error } = useMemberAction();
  const router = useRouter();
  const [confirming, setConfirming] = useState<"leave" | "restart" | null>(
    null,
  );
  const base = `/v1/public/plans/${slug}` as const;

  async function change(
    method: "POST" | "PUT" | "DELETE",
    path: `/v1/public/${string}`,
  ) {
    const result = await run<MemberPlan>(method, path);
    if (result) setData(result.data);
    setConfirming(null);
  }

  async function leave() {
    if (await run("DELETE", `${base}/enrollment`)) router.push("/account");
  }

  return (
    <MemberState resource={resource} onRetry={reload}>
      {(plan) => {
        const enrollment = plan.enrollment;
        if (enrollment === null) {
          return (
            <div className="space-y-4">
              <h1 className="text-3xl font-semibold tracking-tight">
                {plan.title}
              </h1>
              <p>You have not started this plan.</p>
              <button
                type="button"
                className={buttonClass}
                disabled={pending}
                onClick={() => void change("PUT", `${base}/enrollment`)}
              >
                Start this plan
              </button>
              {error !== null && <ErrorText>{error}</ErrorText>}
            </div>
          );
        }
        const done = new Set(enrollment.completedDays);
        const next = nextPlanDay(plan.dayCount, enrollment.completedDays);
        const current = plan.days.find((d) => d.number === next);
        const toggle = (day: PlanDayDto) => (
          <button
            type="button"
            className={
              done.has(day.number) ? secondaryButtonClass : buttonClass
            }
            disabled={pending}
            aria-label={
              done.has(day.number)
                ? `Undo completion of day ${day.number}`
                : `Mark day ${day.number} complete`
            }
            onClick={() =>
              void change(
                done.has(day.number) ? "DELETE" : "PUT",
                `${base}/days/${day.number}/completion`,
              )
            }
          >
            {done.has(day.number) ? "Undo" : "Mark complete"}
          </button>
        );
        return (
          <div className="space-y-8">
            <header className="space-y-3">
              <h1 className="text-3xl font-semibold tracking-tight text-balance">
                {plan.title}
              </h1>
              <p className="text-muted-foreground">{plan.description}</p>
              {!plan.isListed && (
                <p className="rounded-md border bg-muted p-3 text-sm">
                  This plan is no longer listed publicly. You can still finish
                  it.
                </p>
              )}
              <label className="block text-sm">
                <span aria-live="polite">
                  {done.size} of {plan.dayCount} days complete
                </span>
                <progress
                  className="mt-1 h-2 w-full accent-primary"
                  value={done.size}
                  max={plan.dayCount}
                />
              </label>
              {error !== null && <ErrorText>{error}</ErrorText>}
            </header>

            {current ? (
              <section
                aria-labelledby="next-day"
                className="space-y-3 rounded-xl border bg-card p-5"
              >
                <h2 id="next-day" className="text-xl font-semibold">
                  {dayHeading(current)}
                </h2>
                <PlanDayBody day={current} />
                <div className="flex flex-wrap items-center gap-3">
                  {toggle(current)}
                  <Link
                    href={`/account/notes/new?plan=${slug}&day=${current.number}`}
                    className="text-sm underline underline-offset-4"
                  >
                    Add a note
                  </Link>
                </div>
              </section>
            ) : (
              <p className="rounded-xl border bg-card p-5 font-medium">
                You have completed this plan.
              </p>
            )}

            <section aria-labelledby="all-days" className="space-y-2">
              <h2 id="all-days" className="text-lg font-semibold">
                All days
              </h2>
              <ol className="divide-y rounded-xl border">
                {plan.days.map((day) => (
                  <li key={day.number} className="p-3">
                    <details>
                      <summary className="cursor-pointer text-sm font-medium">
                        {done.has(day.number) ? "✓ " : ""}
                        {dayHeading(day)}
                        {done.has(day.number) && (
                          <span className="sr-only"> (complete)</span>
                        )}
                      </summary>
                      <div className="space-y-3 pt-3">
                        <PlanDayBody day={day} />
                        {toggle(day)}
                      </div>
                    </details>
                  </li>
                ))}
              </ol>
            </section>

            <footer className="flex flex-wrap items-center gap-3 border-t pt-4 text-sm">
              {confirming === null ? (
                <>
                  <button
                    type="button"
                    className={secondaryButtonClass}
                    onClick={() => setConfirming("restart")}
                  >
                    Start over
                  </button>
                  <button
                    type="button"
                    className={secondaryButtonClass}
                    onClick={() => setConfirming("leave")}
                  >
                    Leave plan
                  </button>
                  <Link
                    href={`/account/notes?plan=${slug}`}
                    className="underline underline-offset-4"
                  >
                    Your notes on this plan
                  </Link>
                  {plan.isListed && (
                    <Link
                      href={`/plans/${slug}`}
                      className="underline underline-offset-4"
                    >
                      Plan overview
                    </Link>
                  )}
                </>
              ) : (
                <>
                  <span>
                    {confirming === "leave"
                      ? "Leaving erases your progress in this plan."
                      : "Starting over clears every completed day."}
                  </span>
                  <button
                    type="button"
                    className={buttonClass}
                    disabled={pending}
                    onClick={() =>
                      void (confirming === "leave"
                        ? leave()
                        : change("POST", `${base}/enrollment/restart`))
                    }
                  >
                    {confirming === "leave" ? "Leave plan" : "Start over"}
                  </button>
                  <button
                    type="button"
                    className={secondaryButtonClass}
                    onClick={() => setConfirming(null)}
                  >
                    Cancel
                  </button>
                </>
              )}
            </footer>
          </div>
        );
      }}
    </MemberState>
  );
}
