import { auth } from "@clerk/nextjs/server";
import type {
  AdminPlanListResponse,
  AnalyticsResponse,
  ContentOverviewResponse,
  MeResponse,
  ModerationListResponse,
} from "@repo/types";
import { Page, Unavailable } from "@/components/admin-ui";
import { Overview } from "@/components/overview";
import { loadAdmin } from "@/lib/admin-data";
import { REPORTED_COMMENTS } from "@/lib/attention";

/** Loads only what this person's permissions cover; the API decides again. */
async function whenHeld<T>(
  held: boolean,
  path: `/v1/admin/${string}`,
): Promise<T | null> {
  if (!held) return null;
  const result = await loadAdmin<T>(path);
  return result.ok ? result.data : null;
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
  const held: ReadonlySet<string> = new Set(me.data.permissions);
  const analytics = held.has("analytics.view");
  const [content, wide, period, reported, plans] = await Promise.all([
    whenHeld<ContentOverviewResponse>(
      [
        "content.submit",
        "content.edit_own",
        "content.review",
        "content.publish",
      ].some((permission) => held.has(permission)),
      "/v1/admin/content/overview",
    ),
    // Twice the period in one report gives this period and the one before it.
    whenHeld<AnalyticsResponse>(
      analytics,
      `/v1/admin/analytics?days=${range === 7 ? 30 : 90}`,
    ),
    whenHeld<AnalyticsResponse>(analytics, `/v1/admin/analytics?days=${range}`),
    whenHeld<ModerationListResponse>(
      held.has("comments.moderate"),
      REPORTED_COMMENTS,
    ),
    whenHeld<AdminPlanListResponse>(
      held.has("plans.manage"),
      "/v1/admin/plans?page=1&pageSize=30",
    ),
  ]);

  return (
    <Overview
      me={me.data}
      range={range}
      content={content}
      period={period}
      wide={wide}
      reported={reported}
      plans={plans}
    />
  );
}
