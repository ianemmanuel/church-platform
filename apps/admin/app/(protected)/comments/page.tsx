import { auth } from "@clerk/nextjs/server";
import type {
  MeResponse,
  ModerationListResponse,
  ModerationView,
  RestrictionListResponse,
} from "@repo/types";
import { EmptyState } from "@repo/ui/components/empty-state";
import { Pager } from "@repo/ui/components/pager";
import { CircleCheckIcon } from "lucide-react";
import {
  Card,
  Feedback,
  Page,
  Unavailable,
  ViewTabs,
} from "@/components/admin-ui";
import { SubmitButton } from "@/components/confirm-action";
import { ModerationEntry } from "@/components/moderation-entry";
import { loadAdmin } from "@/lib/admin-data";
import { liftAction } from "./actions";

const VIEWS: Record<ModerationView, string> = {
  reported: "Reported",
  hidden: "Hidden",
  all: "All comments",
};

const EMPTY: Record<ModerationView, [string, string]> = {
  reported: ["No open reports", "Comments that members report appear here."],
  hidden: ["Nothing is hidden", "Comments you hide can be shown again here."],
  all: ["No comments yet", "Comments on published sermons appear here."],
};

export default async function CommentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await auth.protect();
  const raw = await searchParams;
  const view =
    (Object.keys(VIEWS) as ModerationView[]).find((v) => v === raw["view"]) ??
    "reported";
  const page = Math.max(
    Number.parseInt(typeof raw["page"] === "string" ? raw["page"] : "1", 10) ||
      1,
    1,
  );

  const [queue, restrictions, me] = await Promise.all([
    loadAdmin<ModerationListResponse>(
      `/v1/admin/comments?view=${view}&page=${page}&pageSize=20`,
    ),
    loadAdmin<RestrictionListResponse>("/v1/admin/comments/restrictions"),
    loadAdmin<MeResponse>("/v1/admin/me"),
  ]);
  if (!queue.ok) {
    return (
      <Page title="Comments">
        <Unavailable status={queue.status} code={queue.code} />
      </Page>
    );
  }
  const canSuspend = me.ok && me.data.permissions.includes("users.manage");
  const pages = Math.max(1, Math.ceil(queue.data.total / 20));

  const [emptyTitle, emptyText] = EMPTY[view];

  return (
    <Page
      title="Comments"
      intro="Comments appear on the site immediately. Look after them here."
    >
      <Feedback searchParams={raw} />
      <ViewTabs
        label="Views"
        items={(Object.keys(VIEWS) as ModerationView[]).map((key) => ({
          href: key === "reported" ? "/comments" : `/comments?view=${key}`,
          label: VIEWS[key],
          current: key === view,
          ...(key === view ? { count: queue.data.total } : {}),
        }))}
      />
      <Card title={VIEWS[view]}>
        {queue.data.items.length === 0 ? (
          <EmptyState icon={<CircleCheckIcon />} title={emptyTitle}>
            {emptyText}
          </EmptyState>
        ) : (
          <ul className="divide-y">
            {queue.data.items.map((item) => (
              <ModerationEntry
                key={item.id}
                item={item}
                canSuspend={canSuspend}
              />
            ))}
          </ul>
        )}
        <Pager
          page={page}
          pages={pages}
          href={(target) => `/comments?view=${view}&page=${target}`}
        />
      </Card>
      {restrictions.ok && restrictions.data.items.length > 0 && (
        <Card title="Members who cannot comment">
          <ul className="divide-y">
            {restrictions.data.items.map((r) => (
              <li
                key={r.userId}
                className="flex flex-wrap items-center gap-3 py-3 text-sm"
              >
                <span className="flex-1 font-medium">{r.name}</span>
                <form action={liftAction}>
                  <input type="hidden" name="userId" value={r.userId} />
                  <SubmitButton variant="outline" size="sm">
                    Allow commenting
                  </SubmitButton>
                </form>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </Page>
  );
}
