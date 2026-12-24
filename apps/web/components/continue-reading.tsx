"use client";

import type { MemberPlanListResponse } from "@repo/types";
import { Button } from "@repo/ui/components/button";
import { EmptyState } from "@repo/ui/components/empty-state";
import { linkClass } from "@repo/ui/components/links";
import { BookMarkedIcon, CircleCheckIcon } from "lucide-react";
import Link from "next/link";
import { MemberState } from "@/components/member-state";
import { useMemberResource } from "@/lib/member-api";

/** The member's started and completed plans. */
export function ContinueReading() {
  const { resource, reload } =
    useMemberResource<MemberPlanListResponse>("/v1/public/plans");
  return (
    <MemberState resource={resource} onRetry={reload}>
      {({ items }) => {
        if (items.length === 0) {
          return (
            <EmptyState
              framed
              icon={<BookMarkedIcon />}
              title="No reading plan yet"
              action={
                <Button asChild>
                  <Link href="/plans">Browse plans</Link>
                </Button>
              }
            >
              You have not started a reading plan yet.
            </EmptyState>
          );
        }
        const active = items.filter((p) => p.completedAt === null);
        const finished = items.filter((p) => p.completedAt !== null);
        return (
          <div className="space-y-4">
            <ul className="grid gap-4">
              {active.map((plan) => (
                <li
                  key={plan.slug}
                  className="relative rounded-xl border bg-card p-5 shadow-resting transition-shadow duration-(--duration-slow) focus-within:ring-[3px] focus-within:ring-ring hover:shadow-raised sm:p-6"
                >
                  <Link
                    href={`/account/plans/${plan.slug}`}
                    className="font-serif text-xl font-medium tracking-tight outline-none after:absolute after:inset-0"
                  >
                    {plan.title}
                  </Link>
                  <p className="mt-1 mb-3.5 flex justify-between gap-4 text-sm text-muted-foreground">
                    <span>
                      {plan.completedCount} of {plan.dayCount} days
                    </span>
                    {plan.nextDay !== null && (
                      <span className="font-medium text-foreground">
                        Next: day {plan.nextDay}
                      </span>
                    )}
                  </p>
                  <progress
                    aria-label={`Progress in ${plan.title}`}
                    className="progress-bar"
                    value={plan.completedCount}
                    max={plan.dayCount}
                  />
                </li>
              ))}
            </ul>
            {finished.length > 0 && (
              <div className="space-y-1">
                <h3 className="text-sm font-semibold">Completed</h3>
                <ul className="text-sm">
                  {finished.map((plan) => (
                    <li
                      key={plan.slug}
                      className="flex min-h-11 items-center gap-2.5"
                    >
                      <CircleCheckIcon
                        aria-hidden
                        className="size-4.5 text-success"
                      />
                      <Link
                        href={`/account/plans/${plan.slug}`}
                        className={linkClass}
                      >
                        {plan.title}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        );
      }}
    </MemberState>
  );
}
