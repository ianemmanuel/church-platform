"use client";

import type { MemberPlanListResponse } from "@repo/types";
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
            <p className="text-sm text-muted-foreground">
              You have not started a reading plan yet.{" "}
              <Link href="/plans" className="underline underline-offset-4">
                Browse plans
              </Link>
            </p>
          );
        }
        const active = items.filter((p) => p.completedAt === null);
        const finished = items.filter((p) => p.completedAt !== null);
        return (
          <div className="space-y-4">
            <ul className="space-y-3">
              {active.map((plan) => (
                <li
                  key={plan.slug}
                  className="space-y-1 rounded-xl border bg-card p-4"
                >
                  <Link
                    href={`/account/plans/${plan.slug}`}
                    className="font-medium underline-offset-4 hover:underline"
                  >
                    {plan.title}
                  </Link>
                  <p className="text-sm text-muted-foreground">
                    {plan.completedCount} of {plan.dayCount} days
                    {plan.nextDay !== null && ` · next: day ${plan.nextDay}`}
                  </p>
                  <progress
                    aria-label={`Progress in ${plan.title}`}
                    className="h-2 w-full accent-primary"
                    value={plan.completedCount}
                    max={plan.dayCount}
                  />
                </li>
              ))}
            </ul>
            {finished.length > 0 && (
              <div className="space-y-1">
                <h3 className="text-sm font-medium">Completed</h3>
                <ul className="text-sm">
                  {finished.map((plan) => (
                    <li key={plan.slug}>
                      <Link
                        href={`/account/plans/${plan.slug}`}
                        className="underline underline-offset-4"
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
