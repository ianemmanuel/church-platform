import type { AnalyticsResponse } from "@repo/types";
import { number } from "@/components/stat-card";

/** A ranked list; the bar behind each row is its share of the top one. */
export function TopSermons({
  items,
}: {
  items: AnalyticsResponse["topSermons"];
}) {
  const most = Math.max(1, ...items.map((item) => item.views));
  return (
    <ol className="space-y-4">
      {items.map((item, index) => (
        <li key={item.slug} className="flex items-start gap-3.5">
          <span
            aria-hidden
            className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-sm font-semibold text-muted-foreground tabular-nums"
          >
            {index + 1}
          </span>
          <div className="min-w-0 flex-1">
            <p className="flex items-baseline justify-between gap-3 text-sm">
              <span className="line-clamp-2 font-medium">{item.title}</span>
              <span className="shrink-0 text-muted-foreground tabular-nums">
                {number(item.views)} views
              </span>
            </p>
            <span
              aria-hidden
              className="mt-2 block h-1.5 overflow-hidden rounded-full bg-muted"
            >
              <span
                className="block h-full rounded-full bg-chart-1"
                style={{ width: `${(item.views / most) * 100}%` }}
              />
            </span>
          </div>
        </li>
      ))}
    </ol>
  );
}
