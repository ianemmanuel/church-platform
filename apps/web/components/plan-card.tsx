import type { PlanSummary } from "@repo/types";
import { ArrowRightIcon } from "lucide-react";
import Link from "next/link";

export const planSize = (plan: {
  dayCount: number;
  referenceCount: number;
}): string =>
  `${plan.dayCount} ${plan.dayCount === 1 ? "day" : "days"} · ${plan.referenceCount} ${
    plan.referenceCount === 1 ? "reading" : "readings"
  }`;

export function PlanCard({
  plan,
  heading: Heading = "h2",
}: {
  plan: PlanSummary;
  heading?: "h2" | "h3";
}) {
  return (
    <li className="group relative flex gap-5 rounded-xl border bg-card p-5 shadow-resting transition-[transform,box-shadow] duration-(--duration-slow) ease-calm focus-within:ring-[3px] focus-within:ring-ring/60 hover:-translate-y-1 hover:shadow-raised sm:p-6">
      <span
        aria-hidden
        className="flex h-18 w-16 shrink-0 flex-col items-center justify-center rounded-lg bg-ivory-deep"
      >
        <span className="text-2xl leading-none font-semibold tabular-nums">
          {plan.dayCount}
        </span>
        <span className="mt-1.5 text-xs font-medium text-gold-strong">
          {plan.dayCount === 1 ? "day" : "days"}
        </span>
      </span>
      <div className="min-w-0 flex-1">
        <Heading className="font-serif text-xl leading-snug font-medium tracking-tight text-balance">
          <Link
            href={`/plans/${plan.slug}`}
            className="outline-none after:absolute after:inset-0"
          >
            {plan.title}
          </Link>
        </Heading>
        <p className="mt-1.5 line-clamp-3 text-sm leading-relaxed text-muted-foreground">
          {plan.description}
        </p>
        <p className="mt-3 flex items-center gap-2 text-sm font-medium">
          {plan.referenceCount}{" "}
          {plan.referenceCount === 1 ? "reading" : "readings"}
          <ArrowRightIcon
            aria-hidden
            className="size-4 text-gold transition-transform duration-(--duration-base) ease-calm group-hover:translate-x-1"
          />
        </p>
      </div>
    </li>
  );
}
