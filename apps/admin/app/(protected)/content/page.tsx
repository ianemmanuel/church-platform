import { auth } from "@clerk/nextjs/server";
import type {
  ContentOverviewResponse,
  MeResponse,
  MessageListResponse,
  MessageStatus,
} from "@repo/types";
import { Badge } from "@repo/ui/components/badge";
import { Button } from "@repo/ui/components/button";
import { Checkbox } from "@repo/ui/components/checkbox";
import { Input } from "@repo/ui/components/input";
import { EmptyState } from "@repo/ui/components/empty-state";
import { Pager } from "@repo/ui/components/pager";
import {
  BookOpenIcon,
  ChevronRightIcon,
  PencilLineIcon,
  PlusIcon,
} from "lucide-react";
import Link from "next/link";
import { Card, Page, Unavailable, ViewTabs } from "@/components/admin-ui";
import { StatusBadge } from "@/components/status-badge";
import { loadAdmin } from "@/lib/admin-data";
import { STATUS_LABELS } from "@/lib/content-messages";
import { ago } from "@/lib/format";

const PAGE_SIZE = 20;
const STATUSES = Object.keys(STATUS_LABELS) as MessageStatus[];

const one = (value: string | string[] | undefined) =>
  typeof value === "string" && value !== "" ? value : undefined;

function link(params: Record<string, string | number | undefined>) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (
      value !== undefined &&
      value !== "" &&
      !(key === "page" && value === 1)
    ) {
      query.set(key, String(value));
    }
  }
  const text = query.toString();
  return text === "" ? "/content" : `/content?${text}`;
}

export default async function ContentPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await auth.protect();
  const raw = await searchParams;
  const q = one(raw["q"])?.slice(0, 100);
  const statusParam = one(raw["status"]);
  const status = STATUSES.find((s) => s === statusParam);
  const mine = one(raw["mine"]) === "true";
  const page = Math.max(Number.parseInt(one(raw["page"]) ?? "1", 10) || 1, 1);

  const query = new URLSearchParams({
    page: String(page),
    pageSize: String(PAGE_SIZE),
  });
  if (q !== undefined) query.set("q", q);
  if (status !== undefined) query.set("status", status);
  if (mine) query.set("mine", "true");

  const [overview, list, me] = await Promise.all([
    loadAdmin<ContentOverviewResponse>("/v1/admin/content/overview"),
    loadAdmin<MessageListResponse>(
      `/v1/admin/content/messages?${query.toString()}`,
    ),
    loadAdmin<MeResponse>("/v1/admin/me"),
  ]);
  if (!overview.ok || !list.ok) {
    const failure = !overview.ok
      ? overview
      : (list as { ok: false; status: number; code: string });
    return (
      <Page title="Sermons">
        <Unavailable status={failure.status} code={failure.code} />
      </Page>
    );
  }
  const held = new Set<string>(me.ok ? me.data.permissions : []);
  const canCreate = held.has("content.submit");
  const reviews = held.has("content.review") || held.has("content.publish");
  const { counts } = overview.data;
  const pages = Math.max(1, Math.ceil(list.data.total / PAGE_SIZE));
  const filtered = q !== undefined || status !== undefined || mine;
  const COUNTS: Partial<Record<MessageStatus, number>> = {
    DRAFT: counts.drafts,
    SUBMITTED: counts.pendingReview,
    CHANGES_REQUESTED: counts.changesRequested,
    APPROVED: counts.approved,
    PUBLISHED: counts.published,
    ARCHIVED: counts.archived,
  };
  // Reviewers find what waits for them first; authors, what needs their edits.
  const order: MessageStatus[] = reviews
    ? ["SUBMITTED", "APPROVED", "PUBLISHED", "CHANGES_REQUESTED", "DRAFT"]
    : ["DRAFT", "CHANGES_REQUESTED", "SUBMITTED", "APPROVED", "PUBLISHED"];
  const tabs = [
    { status: undefined, label: "All", count: counts.total },
    ...[...order, "ARCHIVED" as const].map((s) => ({
      status: s,
      label:
        s === "SUBMITTED" && reviews ? "Waiting for review" : STATUS_LABELS[s],
      count: COUNTS[s] ?? 0,
    })),
  ];

  return (
    <Page
      title={reviews ? "Sermons" : "Your sermons"}
      intro={
        reviews
          ? "Review, approve and publish. Only published sermons appear on the public site."
          : "Write a sermon, then submit it for review. A reviewer’s notes appear on the sermon."
      }
      action={
        canCreate && (
          <Button asChild>
            <Link href="/content/new">
              <PlusIcon aria-hidden />
              New sermon
            </Link>
          </Button>
        )
      }
    >
      <ViewTabs
        label="Status"
        items={tabs.map((tab) => ({
          href: link({
            q,
            status: tab.status,
            mine: mine ? "true" : undefined,
          }),
          label: tab.label,
          count: tab.count,
          current: tab.status === status,
        }))}
      />

      <Card
        title={
          status === "SUBMITTED" && reviews
            ? "Waiting for review"
            : status === undefined
              ? "All sermons"
              : STATUS_LABELS[status]
        }
      >
        <form
          action="/content"
          role="search"
          className="grid grid-cols-[1fr_auto] items-end gap-x-2 gap-y-1 sm:flex sm:flex-wrap sm:gap-3"
        >
          {status !== undefined && (
            <input type="hidden" name="status" value={status} />
          )}
          <label className="flex flex-col gap-1.5 text-sm font-medium sm:w-72">
            Search
            <Input
              type="search"
              name="q"
              defaultValue={q}
              maxLength={100}
              placeholder="Words in the title or text…"
            />
          </label>
          <Button type="submit" variant="outline">
            Search
          </Button>
          {reviews && canCreate && (
            <label className="flex min-h-11 items-center gap-2.5 text-sm md:min-h-9.5">
              <Checkbox name="mine" value="true" defaultChecked={mine} />
              Only mine
            </label>
          )}
          {filtered && (
            <Button asChild variant="link" className="text-link">
              <Link href="/content">Clear</Link>
            </Button>
          )}
        </form>

        {list.data.items.length === 0 ? (
          <EmptyState
            icon={<BookOpenIcon />}
            title={
              status === "SUBMITTED" && reviews && q === undefined
                ? "Nothing is waiting for review"
                : filtered
                  ? "No sermons match"
                  : "No sermons yet"
            }
          >
            {status === "SUBMITTED" && reviews && q === undefined
              ? "Submitted sermons appear here."
              : filtered
                ? "Try another status or fewer words."
                : "Start with a title and a short summary. Nothing is public until it is published."}
          </EmptyState>
        ) : (
          <ul className="-mb-2 divide-y">
            {list.data.items.map((item) => (
              <li
                key={item.id}
                className="group relative flex flex-wrap items-center gap-x-4 gap-y-2 py-4"
              >
                <div className="min-w-0 flex-1 basis-64">
                  <Link
                    href={`/content/${item.id}`}
                    prefetch={false}
                    className="font-medium outline-none group-hover:text-link after:absolute after:inset-0 after:rounded-md focus-visible:after:ring-[3px] focus-visible:after:ring-ring"
                  >
                    {item.title}
                  </Link>
                  <p className="mt-0.5 text-sm text-muted-foreground">
                    {item.author.name ?? "Unknown author"}
                    {item.status === "SUBMITTED" && item.submittedAt !== null
                      ? `, submitted ${ago(item.submittedAt)}`
                      : `, updated ${ago(item.updatedAt)}`}
                  </p>
                </div>
                <span className="flex flex-wrap items-center gap-1.5">
                  {item.hasUnpublishedChanges && (
                    <Badge variant="warning">
                      <PencilLineIcon aria-hidden />
                      Edited since publishing
                    </Badge>
                  )}
                  <StatusBadge status={item.status} />
                </span>
                <ChevronRightIcon
                  aria-hidden
                  className="hidden size-4 text-muted-foreground sm:block"
                />
              </li>
            ))}
          </ul>
        )}

        <Pager
          page={page}
          pages={pages}
          detail={`${list.data.total} sermons`}
          href={(target) =>
            link({ q, status, mine: mine ? "true" : undefined, page: target })
          }
        />
      </Card>
    </Page>
  );
}
