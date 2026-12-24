import { auth } from "@clerk/nextjs/server";
import type { AnalyticsResponse } from "@repo/types";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@repo/ui/components/table";
import { EmptyState } from "@repo/ui/components/empty-state";
import {
  BookCheckIcon,
  BookMarkedIcon,
  BookOpenIcon,
  ChartNoAxesCombinedIcon,
  EyeIcon,
} from "lucide-react";
import { Card, Page, Unavailable, ViewTabs } from "@/components/admin-ui";
import { EngagementChart } from "@/components/engagement-chart";
import { number, StatCard } from "@/components/stat-card";
import { loadAdmin } from "@/lib/admin-data";
import { formatDay } from "@/lib/format";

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

  return (
    <Page
      title="Analytics"
      intro="Anonymous, approximate totals. A visitor counts once per sermon per day, and nobody’s reading is tracked."
    >
      <ViewTabs
        label="Period"
        items={RANGES.map((range) => ({
          href: `/analytics?days=${range}`,
          label: `${range} days`,
          current: range === days,
        }))}
      />
      <p className="text-sm text-muted-foreground">
        {formatDay(from)} to {formatDay(to)} (UTC)
      </p>
      <dl className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard
          label="Sermon views"
          value={number(totals.views)}
          icon={<EyeIcon />}
          detail="opened a sermon"
        />
        <StatCard
          label="Sermon reads"
          value={number(totals.reads)}
          icon={<BookOpenIcon />}
          detail="stayed to read it"
        />
        <StatCard
          label="Plans started"
          value={number(totals.planEnrollments)}
          icon={<BookMarkedIcon />}
          tone="success"
          detail="by signed-in members"
        />
        <StatCard
          label="Plans completed"
          value={number(totals.planCompletions)}
          icon={<BookCheckIcon />}
          tone="success"
          detail="every day marked"
        />
      </dl>
      <Card title="Views and reads by day">
        {totals.views === 0 ? (
          <EmptyState
            icon={<ChartNoAxesCombinedIcon />}
            title="No views in this period"
          >
            The chart fills in as people read published sermons.
          </EmptyState>
        ) : (
          <EngagementChart daily={daily} />
        )}
        <details className="group border-t pt-2">
          <summary className="flex min-h-11 w-fit cursor-pointer items-center rounded-md text-sm font-medium text-link outline-none hover:underline hover:underline-offset-4 focus-visible:ring-[3px] focus-visible:ring-ring">
            Show the numbers for each day
          </summary>
          <div className="max-h-96 overflow-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">Day</TableHead>
                  <TableHead scope="col" className="text-right">
                    Views
                  </TableHead>
                  <TableHead scope="col" className="text-right">
                    Reads
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {[...daily].reverse().map((d) => (
                  <TableRow key={d.day}>
                    <TableCell>{formatDay(d.day)}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {number(d.views)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {number(d.reads)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </details>
      </Card>
      <Card title="Most viewed sermons">
        {topSermons.length === 0 ? (
          <EmptyState icon={<BookOpenIcon />} title="No views yet" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Sermon</TableHead>
                <TableHead scope="col" className="text-right">
                  Views
                </TableHead>
                <TableHead scope="col" className="text-right">
                  Reads
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {topSermons.map((s) => (
                <TableRow key={s.slug}>
                  <TableCell className="font-medium whitespace-normal">
                    {s.title}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {number(s.views)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {number(s.reads)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
    </Page>
  );
}
