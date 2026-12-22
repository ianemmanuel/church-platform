"use client";

import type { MemberPlan } from "@repo/types";
import { Button } from "@repo/ui/components/button";
import { Skeleton } from "@repo/ui/components/skeleton";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ErrorText, MemberState } from "@/components/member-state";
import { useMemberAction, useMemberResource } from "@/lib/member-api";

/** "Start" or "Continue" on the public plan page (member data, never cached). */
export function PlanStart({ slug }: { slug: string }) {
  const { resource, reload } = useMemberResource<MemberPlan>(
    `/v1/public/plans/${slug}`,
  );
  const { run, pending, error } = useMemberAction();
  const router = useRouter();

  async function start() {
    const result = await run<MemberPlan>(
      "PUT",
      `/v1/public/plans/${slug}/enrollment`,
    );
    if (result) router.push(`/account/plans/${slug}`);
  }

  return (
    <div className="space-y-3">
      <MemberState
        resource={resource}
        onRetry={reload}
        skeleton={<Skeleton className="h-12 w-40" />}
        signedOut="Sign in to start this plan and keep your place."
      >
        {(plan) =>
          plan.enrollment === null ? (
            <Button
              type="button"
              size="lg"
              disabled={pending}
              onClick={() => void start()}
            >
              {pending ? "Starting…" : "Start this plan"}
            </Button>
          ) : (
            <Button asChild size="lg">
              <Link href={`/account/plans/${slug}`}>
                {plan.enrollment.completedAt === null
                  ? "Continue reading"
                  : "Review your completed plan"}
              </Link>
            </Button>
          )
        }
      </MemberState>
      {error !== null && <ErrorText>{error}</ErrorText>}
    </div>
  );
}
