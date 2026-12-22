import { cn } from "@repo/ui/lib/utils";
import { TrendingDownIcon, TrendingUpIcon } from "lucide-react";
import type { ReactNode } from "react";

const TONES = {
  info: "bg-info-soft text-info",
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning",
} as const;

export const number = (value: number): string =>
  new Intl.NumberFormat("en").format(value);

/** Percentage change, or null when there is nothing to compare with. */
export const change = (now: number, before: number): number | null =>
  before === 0 ? null : Math.round(((now - before) / before) * 100);

/** A labelled number; belongs inside a `<dl>`. */
export function StatCard({
  label,
  value,
  icon,
  tone = "info",
  trend,
  detail,
}: {
  label: string;
  value: string;
  icon: ReactNode;
  tone?: keyof typeof TONES;
  /** Only where the API's own numbers allow a comparison. */
  trend?: number | null;
  detail: string;
}) {
  return (
    <div className="relative rounded-xl border bg-card p-4 shadow-resting sm:p-5">
      <dt className="pr-11 text-sm font-medium text-muted-foreground">
        {label}
      </dt>
      <dd>
        <span className="mt-2 block text-2xl font-semibold tracking-tight tabular-nums sm:text-[1.75rem]">
          {value}
        </span>
        <span className="mt-1.5 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground sm:text-[0.8125rem]">
          {trend !== undefined && trend !== null && (
            <span
              className={cn(
                "inline-flex items-center gap-1 font-semibold",
                trend >= 0 ? "text-success" : "text-destructive",
              )}
            >
              {trend >= 0 ? (
                <TrendingUpIcon aria-hidden className="size-3.5" />
              ) : (
                <TrendingDownIcon aria-hidden className="size-3.5" />
              )}
              <span className="sr-only">{trend >= 0 ? "Up" : "Down"}</span>
              {Math.abs(trend)}%
            </span>
          )}
          {detail}
        </span>
      </dd>
      <span
        aria-hidden
        className={cn(
          "absolute top-4 right-4 flex size-9 items-center justify-center rounded-lg sm:size-10 [&_svg]:size-4.5",
          TONES[tone],
        )}
      >
        {icon}
      </span>
    </div>
  );
}
