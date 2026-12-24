"use client";

import type { AnalyticsResponse } from "@repo/types";
import { useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

/**
 * Views and reads by day. The one chart in the platform, so the chart library
 * stays in this app instead of `@repo/ui`, away from the public site.
 */
const SERIES = [
  { key: "views", label: "Sermon views", color: "var(--chart-1)" },
  { key: "reads", label: "Sermon reads", color: "var(--chart-2)" },
] as const;

const shortDay = new Intl.DateTimeFormat("en", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const longDay = new Intl.DateTimeFormat("en", {
  weekday: "short",
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

const reducedMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function EngagementChart({
  daily,
}: {
  daily: AnalyticsResponse["daily"];
}) {
  // Draw in once; resizing the window must not replay it.
  const [drawn, setDrawn] = useState(false);
  const total = (key: "views" | "reads") =>
    daily.reduce((sum, day) => sum + day[key], 0);
  return (
    <figure className="space-y-3">
      <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
        {SERIES.map((series) => (
          <li key={series.key} className="flex items-center gap-2">
            <span
              aria-hidden
              className="size-2.5 rounded-full"
              style={{ background: series.color }}
            />
            {series.label}
          </li>
        ))}
      </ul>
      <div aria-hidden className="h-64 w-full sm:h-72">
        <ResponsiveContainer
          width="100%"
          height="100%"
          initialDimension={{ width: 640, height: 272 }}
        >
          <AreaChart
            data={daily}
            margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
            accessibilityLayer={false}
          >
            <defs>
              {SERIES.map((series) => (
                <linearGradient
                  key={series.key}
                  id={`fill-${series.key}`}
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="1"
                >
                  <stop offset="0" stopColor={series.color} stopOpacity={0.2} />
                  <stop
                    offset="1"
                    stopColor={series.color}
                    stopOpacity={0.02}
                  />
                </linearGradient>
              ))}
            </defs>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis
              dataKey="day"
              tickFormatter={(day: string) => shortDay.format(new Date(day))}
              tickLine={false}
              axisLine={false}
              tickMargin={10}
              minTickGap={28}
              tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
            />
            <YAxis
              width={36}
              allowDecimals={false}
              tickLine={false}
              axisLine={false}
              tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
            />
            <Tooltip
              cursor={{ stroke: "var(--border-strong)" }}
              content={({ active, payload, label }) =>
                active === true && payload.length > 0 ? (
                  <div className="rounded-lg border bg-popover px-3 py-2 text-sm shadow-raised">
                    <p className="mb-1 font-medium">
                      {longDay.format(new Date(String(label)))}
                    </p>
                    {SERIES.map((series) => (
                      <p
                        key={series.key}
                        className="flex items-center justify-between gap-6 text-muted-foreground"
                      >
                        <span className="flex items-center gap-2">
                          <span
                            className="size-2 rounded-full"
                            style={{ background: series.color }}
                          />
                          {series.label}
                        </span>
                        <span className="font-medium text-foreground tabular-nums">
                          {String(
                            payload.find((p) => p.dataKey === series.key)
                              ?.value ?? 0,
                          )}
                        </span>
                      </p>
                    ))}
                  </div>
                ) : null
              }
            />
            {SERIES.map((series) => (
              <Area
                key={series.key}
                type="monotone"
                dataKey={series.key}
                stroke={series.color}
                strokeWidth={2}
                fill={`url(#fill-${series.key})`}
                activeDot={{ r: 4, stroke: "var(--card)", strokeWidth: 2 }}
                isAnimationActive={!drawn && !reducedMotion()}
                onAnimationEnd={() => setDrawn(true)}
                animationDuration={600}
              />
            ))}
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <figcaption className="sr-only">
        {total("views")} views and {total("reads")} reads over {daily.length}{" "}
        days. The Analytics page lists every day.
      </figcaption>
    </figure>
  );
}
