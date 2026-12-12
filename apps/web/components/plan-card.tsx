import type { PlanSummary } from "@repo/types";
import Link from "next/link";

export const planSize = (plan: {
  dayCount: number;
  referenceCount: number;
}): string =>
  `${plan.dayCount} ${plan.dayCount === 1 ? "day" : "days"} · ${plan.referenceCount} ${
    plan.referenceCount === 1 ? "reading" : "readings"
  }`;

export function PlanCard({ plan }: { plan: PlanSummary }) {
  return (
    <li className="relative space-y-2 rounded-xl border bg-card p-4 text-card-foreground focus-within:ring-2 focus-within:ring-ring hover:bg-accent/40">
      <h2 className="text-lg font-semibold tracking-tight text-balance">
        <Link
          href={`/plans/${plan.slug}`}
          className="after:absolute after:inset-0 focus:outline-none"
        >
          {plan.title}
        </Link>
      </h2>
      <p className="text-sm text-muted-foreground">{planSize(plan)}</p>
      <p className="line-clamp-3 text-sm leading-relaxed">{plan.description}</p>
    </li>
  );
}
