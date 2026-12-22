import { auth } from "@clerk/nextjs/server";
import type {
  AdminPlanListResponse,
  AnalyticsResponse,
  ContentOverviewResponse,
  MeResponse,
  ModerationListResponse,
  PermissionCatalogueResponse,
} from "@repo/types";
import { Badge } from "@repo/ui/components/badge";
import {
  BookCheckIcon,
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
import type { ReactNode } from "react";
import {
  Card,
  EmptyState,
  MoreLink,
  Notice,
  Page,
  Unavailable,
  ViewTabs,
} from "@/components/admin-ui";
import { BrowserIdentityCheck } from "@/components/browser-identity-check";
import { EngagementChart } from "@/components/engagement-chart";
import { ModerationEntry } from "@/components/moderation-entry";
import { change, number, StatCard } from "@/components/stat-card";
import { StatusBadge } from "@/components/status-badge";
import { TopSermons } from "@/components/top-sermons";
import { loadAdmin } from "@/lib/admin-data";
import { REPORTED_COMMENTS } from "@/lib/attention";
import { ago, ROLE_NAMES } from "@/lib/format";

const ROLE_TEXT = {
  SUPER_ADMIN: "Every permission. Granted only from the server terminal.",
  PASTOR:
    "The permissions the platform administrator assigned to the current appointment.",
  CONTRIBUTOR: "The permissions the Pastor assigned to you.",
} as const;

const sum = (days: AnalyticsResponse["daily"], key: "views" | "reads") =>
  days.reduce((total, day) => total + day[key], 0);

/** Loads only what this person's permissions cover; the API decides again. */
async function whenHeld<T>(
  held: boolean,
  path: `/v1/admin/${string}`,
): Promise<T | null> {
  if (!held) return null;
  const result = await loadAdmin<T>(path);
  return result.ok ? result.data : null;
}

function QuickActions({
  held,
  wide = false,
}: {
  held: ReadonlySet<string>;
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
      className="self-start rounded-xl bg-sidebar p-5 text-sidebar-accent-foreground shadow-resting sm:p-6"
    >
      <h2 id="quick" className="text-base font-semibold tracking-tight">
        Quick actions
      </h2>
      <ul
        className={`mt-4 grid gap-2 ${wide ? "sm:grid-cols-2 lg:grid-cols-3" : ""}`}
      >
        {actions.map((action) => (
          <li key={action.href}>
            <Link
              href={action.href}
              prefetch={false}
              className="group/action flex min-h-11 items-center gap-3 rounded-lg bg-sidebar-accent/70 px-4 text-sm font-medium transition-colors duration-(--duration-fast) outline-none hover:bg-sidebar-accent focus-visible:ring-[3px] focus-visible:ring-sidebar-foreground/60 [&_svg]:size-4"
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

function PlanCount({
  icon,
  value,
  label,
  className,
}: {
  icon: ReactNode;
  value: number;
  label: string;
  className: string;
}) {
  return (
    <div className="flex flex-col-reverse items-center text-center">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="flex flex-col items-center">
        <span
          aria-hidden
          className={`mb-3 flex size-14 items-center justify-center rounded-full border-2 [&_svg]:size-5 ${className}`}
        >
          {icon}
        </span>
        <span className="text-2xl leading-tight font-semibold tabular-nums">
          {number(value)}
        </span>
      </dd>
    </div>
  );
}

export default async function OverviewPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await auth.protect();
  const range = (await searchParams)["days"] === "30" ? 30 : 7;
  const me = await loadAdmin<MeResponse>("/v1/admin/me");
  if (!me.ok) {
    return (
      <Page title="Overview">
        <Unavailable status={me.status} code={me.code} />
      </Page>
    );
  }
  const { accountStatus, roles, permissions, contributorStatus } = me.data;
  const held: ReadonlySet<string> = new Set(permissions);
  const writes = held.has("content.submit") || held.has("content.edit_own");
  const reviews = held.has("content.review") || held.has("content.publish");

  // Twice the period in one report gives this period and the one before it.
  const analytics = held.has("analytics.view");
  const [content, wide, period, reported, plans, catalogue] = await Promise.all(
    [
      whenHeld<ContentOverviewResponse>(
        writes || reviews,
        "/v1/admin/content/overview",
      ),
      whenHeld<AnalyticsResponse>(
        analytics,
        range === 7
          ? "/v1/admin/analytics?days=30"
          : "/v1/admin/analytics?days=90",
      ),
      whenHeld<AnalyticsResponse>(
        analytics,
        `/v1/admin/analytics?days=${range}`,
      ),
      whenHeld<ModerationListResponse>(
        held.has("comments.moderate"),
        REPORTED_COMMENTS,
      ),
      whenHeld<AdminPlanListResponse>(
        held.has("plans.manage"),
        "/v1/admin/plans?page=1&pageSize=30",
      ),
      whenHeld<PermissionCatalogueResponse>(true, "/v1/admin/permissions"),
    ],
  );
  const describe = new Map(
    catalogue?.permissions.map((p) => [p.key, p.description]),
  );
  const before = wide?.daily.slice(-range * 2, -range) ?? [];
  const against = `vs the ${range} days before`;
  // Beside the only card of its row, so no row is left half empty.
  const quickBeside = (content === null) !== (reported === null);
  const planCount = (status: string) =>
    plans?.items.filter((plan) => plan.status === status).length ?? 0;

  return (
    <Page
      title={`Welcome${me.data.name === null ? "" : `, ${me.data.name}`}`}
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
        <div className="grid gap-4 lg:grid-cols-3">
          <Card title="Views and reads" className="lg:col-span-2">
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
            <MoreLink href={`/analytics?days=${range}`}>
              View all analytics
            </MoreLink>
          </Card>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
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
                        className="block truncate rounded-sm text-sm font-medium outline-none after:absolute after:inset-0 after:rounded-md hover:underline hover:underline-offset-4 focus-visible:after:ring-[3px] focus-visible:after:ring-ring/50"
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
            <MoreLink href="/content">View all sermons</MoreLink>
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
            <MoreLink href="/comments">View all comments</MoreLink>
          </Card>
        )}
        {quickBeside && <QuickActions held={held} />}
      </div>

      {plans === null && !quickBeside && <QuickActions held={held} wide />}
      {plans !== null && (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card title="Reading plans" className="lg:col-span-2">
            <dl className="my-auto grid grid-cols-2 gap-x-4 gap-y-7 py-2 sm:grid-cols-4">
              <PlanCount
                icon={<BookMarkedIcon />}
                value={planCount("PUBLISHED")}
                label="Published"
                className="border-info/40 text-info"
              />
              <PlanCount
                icon={<BookOpenIcon />}
                value={planCount("DRAFT")}
                label="Drafts"
                className="border-border-strong text-muted-foreground"
              />
              {period !== null && (
                <>
                  <PlanCount
                    icon={<UsersRoundIcon />}
                    value={period.totals.planEnrollments}
                    label={`Started, ${range} days`}
                    className="border-success/40 text-success"
                  />
                  <PlanCount
                    icon={<BookCheckIcon />}
                    value={period.totals.planCompletions}
                    label={`Completed, ${range} days`}
                    className="border-success/40 text-success"
                  />
                </>
              )}
            </dl>
            <MoreLink href="/plans">Manage reading plans</MoreLink>
          </Card>
          {!quickBeside && <QuickActions held={held} />}
        </div>
      )}

      <Card title="What you can access" id="access">
        {roles.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            You have no role yet. The platform administrator appoints the
            Pastor; the Pastor invites Contributors.
          </p>
        ) : (
          <ul className="space-y-2 text-sm">
            {roles.map((role) => (
              <li key={role} className="flex flex-wrap items-center gap-2">
                <Badge variant="info">{ROLE_NAMES[role]}</Badge>
                <span className="text-muted-foreground">{ROLE_TEXT[role]}</span>
              </li>
            ))}
          </ul>
        )}
        {permissions.length > 0 && (
          <ul className="grid gap-x-8 gap-y-2.5 text-sm sm:grid-cols-2">
            {permissions.map((permission) => (
              <li key={permission} className="flex gap-2.5">
                <CircleCheckIcon
                  aria-hidden
                  className="mt-0.5 size-4 shrink-0 text-success"
                />
                <span>
                  {describe.get(permission) ?? permission}{" "}
                  <code className="text-xs text-muted-foreground">
                    {permission}
                  </code>
                </span>
              </li>
            ))}
          </ul>
        )}
        <BrowserIdentityCheck />
      </Card>
    </Page>
  );
}
