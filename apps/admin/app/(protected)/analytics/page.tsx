import { auth } from "@clerk/nextjs/server";
import type { AnalyticsResponse } from "@repo/types";
import Link from "next/link";
import {
  Card,
  Page,
  secondaryButtonClass,
  Unavailable,
} from "@/components/admin-ui";
import { loadAdmin } from "@/lib/admin-data";

const RANGES = ["7", "30", "90"];

export default async function AnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await auth.protect();
  const raw = (await searchParams)["days"];
  const days = RANGES.find((r) => r === raw) ?? "30";
  const report = await loadAdmin<AnalyticsResponse>(
    `/v1/admin/analytics?days=${days}`,
  );
  if (!report.ok) {
    return (
      <Page title="Analytics">
        <Unavailable status={report.status} code={report.code} />
      </Page>
    );
  }
  const { totals, daily, topSermons, from, to } = report.data;
  const peak = Math.max(1, ...daily.map((d) => d.views));
  const tiles: [string, number][] = [
    ["Sermon views", totals.views],
    ["Meaningful reads", totals.reads],
    ["Plans started", totals.planEnrollments],
    ["Plans completed", totals.planCompletions],
  ];

  return (
    <Page
      title="Analytics"
      intro="Anonymous, approximate totals. A visitor counts once per sermon per day; no one's reading is tracked."
    >
      <nav aria-label="Period" className="flex gap-2">
        {RANGES.map((range) => (
          <Link
            key={range}
            href={`/analytics?days=${range}`}
            aria-current={range === days ? "page" : undefined}
            className={`${secondaryButtonClass} ${range === days ? "bg-muted" : ""}`}
          >
            {range} days
          </Link>
        ))}
      </nav>
      <p className="text-sm text-muted-foreground">
        {from} to {to} (UTC)
      </p>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {tiles.map(([name, value]) => (
          <div key={name} className="rounded-xl border bg-card p-4">
            <dt className="text-xs text-muted-foreground">{name}</dt>
            <dd className="text-2xl font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      <Card title="Most viewed sermons">
        {topSermons.length === 0 ? (
          <p className="text-sm text-muted-foreground">No views yet.</p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b">
                <th scope="col" className="py-2 font-medium">
                  Sermon
                </th>
                <th scope="col" className="py-2 text-right font-medium">
                  Views
                </th>
                <th scope="col" className="py-2 text-right font-medium">
                  Reads
                </th>
              </tr>
            </thead>
            <tbody>
              {topSermons.map((s) => (
                <tr key={s.slug} className="border-b last:border-0">
                  <td className="py-2">{s.title}</td>
                  <td className="py-2 text-right tabular-nums">{s.views}</td>
                  <td className="py-2 text-right tabular-nums">{s.reads}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      <Card title="Views by day">
        <ul className="space-y-1 text-xs tabular-nums">
          {daily.map((d) => (
            <li key={d.day} className="flex items-center gap-2">
              <span className="w-20 shrink-0">{d.day}</span>
              <span aria-hidden className="h-2 flex-1">
                <span
                  className="block h-2 rounded bg-primary"
                  style={{ width: `${(d.views / peak) * 100}%` }}
                />
              </span>
              <span className="w-32 shrink-0 text-right">
                {d.views} views · {d.reads} reads
              </span>
            </li>
          ))}
        </ul>
      </Card>
    </Page>
  );
}
