import type {
  AdminPlanListResponse,
  AnalyticsResponse,
  ContentOverviewResponse,
  MeResponse,
  ModerationListResponse,
} from "@repo/types";
import { EmptyState } from "@repo/ui/components/empty-state";
import { MoreLink } from "@repo/ui/components/links";
import { cn } from "@repo/ui/lib/utils";
import {
  BookMarkedIcon,
  BookOpenIcon,
  ChartNoAxesCombinedIcon,
  ChevronRightIcon,
  CircleCheckIcon,
  ClipboardCheckIcon,
  EyeIcon,
  MegaphoneIcon,
  MessagesSquareIcon,
  PercentIcon,
  PlusIcon,
  UsersRoundIcon,
} from "lucide-react";
import Link from "next/link";
import { Card, Notice, Page, ViewTabs } from "@/components/admin-ui";
import { EngagementChart } from "@/components/engagement-chart";
import { ModerationEntry } from "@/components/moderation-entry";
import { change, number, StatCard } from "@/components/stat-card";
import { StatusBadge } from "@/components/status-badge";
import { TopSermons } from "@/components/top-sermons";
import { ago } from "@/lib/format";

const sum = (days: AnalyticsResponse["daily"], key: "views" | "reads") =>
  days.reduce((total, day) => total + day[key], 0);

function QuickActions({
  held,
  wide = false,
}: {
  held: ReadonlySet<string>;
  /** Has a row to itself, however wide the screen is. */
  wide?: boolean;
}) {
  const actions = [
    {
      show: held.has("content.submit"),
      href: "/content/new",
      label: "New sermon",
      icon: <PlusIcon />,
    },
    {
      show: held.has("content.review"),
      href: "/content?status=SUBMITTED",
      label: "Review sermons",
      icon: <ClipboardCheckIcon />,
    },
    {
      show: held.has("announcements.manage"),
      href: "/announcements/new",
      label: "New announcement",
      icon: <MegaphoneIcon />,
    },
    {
      show: held.has("plans.manage"),
      href: "/plans/new",
      label: "New reading plan",
      icon: <BookMarkedIcon />,
    },
    {
      show: held.has("analytics.view"),
      href: "/analytics",
      label: "View analytics",
      icon: <ChartNoAxesCombinedIcon />,
    },
    {
      show: held.has("contributors.view"),
      href: "/contributors",
      label: "Manage contributors",
      icon: <UsersRoundIcon />,
    },
  ].filter((action) => action.show);
  if (actions.length === 0) return null;
  return (
    <section
      aria-labelledby="quick"
      className="on-navy rounded-xl bg-sidebar p-5 text-sidebar-accent-foreground shadow-resting sm:p-6"
    >
      <h2 id="quick" className="text-base font-semibold tracking-tight">
        Quick actions
      </h2>
      <ul
        className={cn(
          "mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3",
          !wide && "xl:grid-cols-1",
        )}
      >
        {actions.map((action) => (
          <li key={action.href}>
            <Link
              href={action.href}
              prefetch={false}
              className="group/action flex min-h-11 items-center gap-3 rounded-lg bg-sidebar-accent/70 px-4 text-sm font-medium transition-colors duration-(--duration-fast) outline-none hover:bg-sidebar-accent focus-visible:ring-[3px] focus-visible:ring-ring [&_svg]:size-4"
            >
              <span aria-hidden>{action.icon}</span>
              {action.label}
              <ChevronRightIcon
                aria-hidden
                className="ml-auto text-sidebar-muted transition-transform duration-(--duration-fast) group-hover/action:translate-x-0.5"
              />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What there is and what was touched last; figures only the API reported. */
function PlansCard({
  plans,
  period,
  range,
  className,
}: {
  plans: AdminPlanListResponse;
  period: AnalyticsResponse | null;
  range: 7 | 30;
  className: string;
}) {
  const withStatus = (status: string) =>
    plans.items.filter((plan) => plan.status === status).length;
  const figures: [label: string, value: number][] = [
    // One page of plans is loaded: count by status only if it holds them all.
    ...(plans.total === plans.items.length
      ? ([
          ["Published", withStatus("PUBLISHED")],
          ["Drafts", withStatus("DRAFT")],
        ] as [string, number][])
      : ([["Plans", plans.total]] as [string, number][])),
    ...(period === null
      ? []
      : ([
          [`Started, last ${range} days`, period.totals.planEnrollments],
          [`Completed, last ${range} days`, period.totals.planCompletions],
        ] as [string, number][])),
  ];
  return (
    <Card title="Reading plans" className={className}>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 rounded-lg bg-muted/60 px-4 py-3.5 sm:flex sm:flex-wrap sm:gap-x-10">
        {figures.map(([label, value]) => (
          <div key={label} className="flex flex-col-reverse">
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="text-xl font-semibold tabular-nums">
              {number(value)}
            </dd>
          </div>
        ))}
      </dl>
      {plans.items.length === 0 ? (
        <EmptyState icon={<BookMarkedIcon />} title="No reading plans yet">
          Start with a title and add the first day of readings.
        </EmptyState>
      ) : (
        <ul className="-my-1 divide-y">
          {plans.items.slice(0, 3).map((plan) => (
            <li
              key={plan.id}
              className="relative flex flex-wrap items-center gap-x-3 gap-y-1.5 py-3"
            >
              <span className="min-w-0 flex-1 basis-48">
                <Link
                  href={`/plans/${plan.id}`}
                  prefetch={false}
                  className="block truncate rounded-sm text-sm font-medium outline-none after:absolute after:inset-0 after:rounded-md hover:underline hover:underline-offset-4 focus-visible:after:ring-[3px] focus-visible:after:ring-ring"
                >
                  {plan.title}
                </Link>
                <span className="block text-sm text-muted-foreground">
                  {plan.dayCount} {plan.dayCount === 1 ? "day" : "days"},
                  updated {ago(plan.updatedAt)}
                </span>
              </span>
              <StatusBadge status={plan.status} />
            </li>
          ))}
        </ul>
      )}
      <MoreLink href="/plans" className="mt-auto self-start">
        Manage reading plans
      </MoreLink>
    </Card>
  );
}

export interface OverviewData {
  me: MeResponse;
  range: 7 | 30;
  content: ContentOverviewResponse | null;
  /** The chosen period, and a longer one that also covers the one before. */
  period: AnalyticsResponse | null;
  wide: AnalyticsResponse | null;
  reported: ModerationListResponse | null;
  plans: AdminPlanListResponse | null;
}

/** The overview, drawn from what the API returned: null is not permitted. */
export function Overview({
  me,
  range,
  content,
  period,
  wide,
  reported,
  plans,
}: OverviewData) {
  const { accountStatus, roles, permissions, contributorStatus } = me;
  const held: ReadonlySet<string> = new Set(permissions);
  const reviews = held.has("content.review") || held.has("content.publish");
  const before = wide?.daily.slice(-range * 2, -range) ?? [];
  const against = `vs the ${range} days before`;
  // Beside the only card of its row, so no row is left half empty.
  const quickBeside = (content === null) !== (reported === null);

  return (
    <Page
      title={`Welcome${me.name === null ? "" : `, ${me.name}`}`}
      intro={
        permissions.length === 0
          ? "Your account is signed in."
          : "Here is what is happening on the church site."
      }
      action={
        period !== null && (
          <ViewTabs
            label="Period"
            items={[
              { href: "/", label: "Last 7 days", current: range === 7 },
              {
                href: "/?days=30",
                label: "Last 30 days",
                current: range === 30,
              },
            ]}
          />
        )
      }
    >
      {accountStatus === "NOT_SYNCED" && (
        <Notice tone="warning">
          Your account has not reached the platform yet. It usually arrives
          within a minute of signing up; reload the page shortly.
        </Notice>
      )}
      {accountStatus !== "ACTIVE" && accountStatus !== "NOT_SYNCED" && (
        <Notice tone="warning">
          Your account is not active, so you have no permissions at the moment.
        </Notice>
      )}
      {contributorStatus === "SUSPENDED" && (
        <Notice tone="warning">
          The Pastor has suspended your Contributor access.
        </Notice>
      )}
      {!reviews && (content?.counts.changesRequested ?? 0) > 0 && (
        <Notice tone="warning">
          <Link
            href="/content?status=CHANGES_REQUESTED"
            className="font-medium underline underline-offset-4"
          >
            A reviewer asked for changes to {content?.counts.changesRequested}{" "}
            of your sermons
          </Link>
          . Open it to read the note.
        </Notice>
      )}

      {period !== null && (
        <dl className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <StatCard
            label="Sermon views"
            value={number(period.totals.views)}
            icon={<EyeIcon />}
            trend={change(period.totals.views, sum(before, "views"))}
            detail={against}
          />
          <StatCard
            label="Sermon reads"
            value={number(period.totals.reads)}
            icon={<BookOpenIcon />}
            trend={change(period.totals.reads, sum(before, "reads"))}
            detail={against}
          />
          <StatCard
            label="Plans started"
            value={number(period.totals.planEnrollments)}
            icon={<BookMarkedIcon />}
            tone="success"
            detail={`${number(period.totals.planCompletions)} completed`}
          />
          <StatCard
            label="Read rate"
            value={
              period.totals.views === 0
                ? "None yet"
                : `${Math.round((period.totals.reads / period.totals.views) * 100)}%`
            }
            icon={<PercentIcon />}
            tone="warning"
            detail="of views became a full read"
          />
        </dl>
      )}

      {period === null && content !== null && (
        <dl className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <StatCard
            label="Drafts"
            value={number(content.counts.drafts)}
            icon={<BookOpenIcon />}
            detail="not submitted yet"
          />
          <StatCard
            label="In review"
            value={number(content.counts.pendingReview)}
            icon={<ClipboardCheckIcon />}
            detail="waiting for a reviewer"
          />
          <StatCard
            label="Changes requested"
            value={number(content.counts.changesRequested)}
            icon={<MessagesSquareIcon />}
            tone="warning"
            detail="ready for you to edit"
          />
          <StatCard
            label="Published"
            value={number(content.counts.published)}
            icon={<CircleCheckIcon />}
            tone="success"
            detail="live on the site"
          />
        </dl>
      )}

      {period !== null && (
        <div className="grid gap-4 xl:grid-cols-3">
          <Card title="Views and reads" className="xl:col-span-2">
            {period.totals.views === 0 ? (
              <EmptyState
                icon={<ChartNoAxesCombinedIcon />}
                title="No views in this period"
              >
                The chart fills in as people read published sermons.
              </EmptyState>
            ) : (
              <EngagementChart daily={period.daily} />
            )}
          </Card>
          <Card title="Top sermons">
            {period.topSermons.length === 0 ? (
              <EmptyState icon={<BookOpenIcon />} title="No views yet" />
            ) : (
              <TopSermons items={period.topSermons.slice(0, 5)} />
            )}
            <MoreLink
              className="mt-auto self-start"
              href={`/analytics?days=${range}`}
            >
              View all analytics
            </MoreLink>
          </Card>
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-2">
        {content !== null && (
          <Card
            title={reviews ? "Recently updated sermons" : "Your recent sermons"}
          >
            {content.recent.length === 0 ? (
              <EmptyState icon={<BookOpenIcon />} title="No sermons yet">
                New sermons appear here as soon as they are saved.
              </EmptyState>
            ) : (
              <ul className="-my-1 divide-y">
                {content.recent.slice(0, 5).map((item) => (
                  <li
                    key={item.id}
                    className="relative flex flex-wrap items-center gap-x-3 gap-y-1.5 py-3"
                  >
                    <span className="min-w-0 flex-1 basis-48">
                      <Link
                        href={`/content/${item.id}`}
                        prefetch={false}
                        className="block truncate rounded-sm text-sm font-medium outline-none after:absolute after:inset-0 after:rounded-md hover:underline hover:underline-offset-4 focus-visible:after:ring-[3px] focus-visible:after:ring-ring"
                      >
                        {item.title}
                      </Link>
                      <span className="block text-sm text-muted-foreground">
                        {item.author.name ?? "Unknown author"},{" "}
                        {ago(item.updatedAt)}
                      </span>
                    </span>
                    <StatusBadge status={item.status} />
                  </li>
                ))}
              </ul>
            )}
            <MoreLink className="mt-auto self-start" href="/content">
              View all sermons
            </MoreLink>
          </Card>
        )}
        {reported !== null && (
          <Card title="Comment moderation">
            <ViewTabs
              label="Comments"
              items={[
                {
                  href: "/comments",
                  label: "Reported",
                  current: true,
                  count: reported.total,
                },
                {
                  href: "/comments?view=hidden",
                  label: "Hidden",
                  current: false,
                },
                { href: "/comments?view=all", label: "All", current: false },
              ]}
            />
            {reported.items.length === 0 ? (
              <EmptyState icon={<CircleCheckIcon />} title="No open reports">
                Comments that members report appear here.
              </EmptyState>
            ) : (
              <ul className="divide-y">
                {reported.items.slice(0, 3).map((item) => (
                  <ModerationEntry
                    key={item.id}
                    item={item}
                    canSuspend={false}
                    brief
                  />
                ))}
              </ul>
            )}
            <MoreLink className="mt-auto self-start" href="/comments">
              View all comments
            </MoreLink>
          </Card>
        )}
        {quickBeside && <QuickActions held={held} />}
      </div>

      {plans === null && !quickBeside && <QuickActions held={held} wide />}
      {plans !== null && (
        <div className="grid gap-4 xl:grid-cols-3">
          <PlansCard
            plans={plans}
            period={period}
            range={range}
            className={cn(quickBeside ? "xl:col-span-3" : "xl:col-span-2")}
          />
          {!quickBeside && <QuickActions held={held} />}
        </div>
      )}

      {roles.length === 0 && (
        <Card title="Waiting for a role">
          <p className="text-sm leading-relaxed text-muted-foreground">
            You can sign in, but there is nothing for you to manage yet. The
            platform administrator appoints the Pastor, and the Pastor invites
            Contributors.
          </p>
        </Card>
      )}
    </Page>
  );
}
