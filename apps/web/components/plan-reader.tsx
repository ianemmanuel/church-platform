"use client";

import { nextPlanDay } from "@repo/content";
import type { MemberPlan, PlanDayDto } from "@repo/types";
import { Alert, AlertDescription } from "@repo/ui/components/alert";
import { Button } from "@repo/ui/components/button";
import { Skeleton } from "@repo/ui/components/skeleton";
import { linkClass } from "@repo/ui/components/links";
import { CheckIcon, ChevronDownIcon, PartyPopperIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ErrorText, MemberState } from "@/components/member-state";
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
    <MemberState
      resource={resource}
      onRetry={reload}
      skeleton={
        <div className="space-y-8">
          <Skeleton className="h-12 w-3/4" />
          <Skeleton className="h-6 w-full" />
          <Skeleton className="h-52 rounded-xl" />
          <Skeleton className="h-72 rounded-xl" />
        </div>
      }
    >
      {(plan) => {
        const enrollment = plan.enrollment;
        if (enrollment === null) {
          return (
            <div className="space-y-4">
              <h1 className="font-serif text-4xl font-medium tracking-tight">
                {plan.title}
              </h1>
              <p>You have not started this plan.</p>
              <Button
                type="button"
                disabled={pending}
                onClick={() => void change("PUT", `${base}/enrollment`)}
              >
                Start this plan
              </Button>
              {error !== null && <ErrorText>{error}</ErrorText>}
            </div>
          );
        }
        const done = new Set(enrollment.completedDays);
        const next = nextPlanDay(plan.dayCount, enrollment.completedDays);
        const current = plan.days.find((d) => d.number === next);
        const toggle = (day: PlanDayDto) => (
          <Button
            type="button"
            variant={done.has(day.number) ? "outline" : "default"}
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
          </Button>
        );
        return (
          <div className="space-y-8">
            <header className="space-y-3">
              <h1 className="font-serif text-4xl leading-[1.1] font-medium tracking-tight text-balance sm:text-5xl">
                {plan.title}
              </h1>
              <p className="text-lg leading-relaxed text-pretty text-muted-foreground">
                {plan.description}
              </p>
              {!plan.isListed && (
                <Alert role="note">
                  <AlertDescription>
                    This plan is no longer listed publicly. You can still finish
                    it.
                  </AlertDescription>
                </Alert>
              )}
              <label className="block pt-2 text-sm font-medium">
                <span aria-live="polite">
                  {done.size} of {plan.dayCount} days complete
                </span>
                <progress
                  className="progress-bar mt-2.5"
                  value={done.size}
                  max={plan.dayCount}
                />
              </label>
              {error !== null && <ErrorText>{error}</ErrorText>}
            </header>

            {current ? (
              <section
                aria-labelledby="next-day"
                className="space-y-5 rounded-xl border bg-card p-6 shadow-raised sm:p-8"
              >
                <h2 id="next-day" className="text-lg font-semibold">
                  {dayHeading(current)}
                </h2>
                <PlanDayBody day={current} />
                <div className="flex flex-wrap items-center gap-3">
                  {toggle(current)}
                  <Link
                    href={`/account/notes/new?plan=${slug}&day=${current.number}`}
                    className={`inline-flex min-h-11 items-center text-sm ${linkClass}`}
                  >
                    Add a note
                  </Link>
                </div>
              </section>
            ) : (
              <p className="flex items-center gap-3 rounded-xl border bg-success-soft p-6 text-lg font-semibold text-success">
                <PartyPopperIcon aria-hidden className="size-6" />
                You have completed this plan.
              </p>
            )}

            <section aria-labelledby="all-days" className="space-y-2">
              <h2
                id="all-days"
                className="font-serif text-2xl font-medium tracking-tight"
              >
                All days
              </h2>
              <ol className="mt-4 divide-y overflow-hidden rounded-xl border bg-card">
                {plan.days.map((day) => (
                  <li key={day.number}>
                    <details className="group">
                      <summary className="flex min-h-14 list-none items-center gap-3.5 px-4 text-sm font-medium outline-none hover:bg-ivory focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-inset [&::-webkit-details-marker]:hidden">
                        <span
                          aria-hidden
                          className={
                            done.has(day.number)
                              ? "flex size-6 shrink-0 items-center justify-center rounded-full bg-success text-primary-foreground"
                              : "size-6 shrink-0 rounded-full border border-border-strong"
                          }
                        >
                          {done.has(day.number) && (
                            <CheckIcon className="size-3.5" />
                          )}
                        </span>
                        <span className="flex-1">
                          {dayHeading(day)}
                          {done.has(day.number) && (
                            <span className="sr-only"> (complete)</span>
                          )}
                        </span>
                        <ChevronDownIcon
                          aria-hidden
                          className="size-4 text-muted-foreground transition-transform duration-(--duration-base) ease-calm group-open:rotate-180"
                        />
                      </summary>
                      <div className="space-y-4 px-4 pt-1 pb-5 pl-13.5">
                        <PlanDayBody day={day} />
                        {toggle(day)}
                      </div>
                    </details>
                  </li>
                ))}
              </ol>
            </section>

            <footer className="flex flex-wrap items-center gap-x-4 gap-y-3 border-t pt-6 text-sm">
              {confirming === null ? (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setConfirming("restart")}
                  >
                    Start over
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setConfirming("leave")}
                  >
                    Leave plan
                  </Button>
                  <Link
                    href={`/account/notes?plan=${slug}`}
                    className={`inline-flex min-h-11 items-center ${linkClass}`}
                  >
                    Your notes on this plan
                  </Link>
                  {plan.isListed && (
                    <Link
                      href={`/plans/${slug}`}
                      className={`inline-flex min-h-11 items-center ${linkClass}`}
                    >
                      Plan overview
                    </Link>
                  )}
                </>
              ) : (
                <>
                  <span className="w-full font-medium">
                    {confirming === "leave"
                      ? "Leaving erases your progress in this plan."
                      : "Starting over clears every completed day."}
                  </span>
                  <Button
                    type="button"
                    variant="destructive"
                    disabled={pending}
                    onClick={() =>
                      void (confirming === "leave"
                        ? leave()
                        : change("POST", `${base}/enrollment/restart`))
                    }
                  >
                    {confirming === "leave" ? "Leave plan" : "Start over"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setConfirming(null)}
                  >
                    Cancel
                  </Button>
                </>
              )}
            </footer>
          </div>
        );
      }}
    </MemberState>
  );
}
