import { auth } from "@clerk/nextjs/server";
import type {
  ContentOverviewResponse,
  MeResponse,
  MessageListResponse,
  MessageStatus,
} from "@repo/types";
import Link from "next/link";
import {
  Badge,
  buttonClass,
  Card,
  inputClass,
  Page,
  secondaryButtonClass,
  Unavailable,
} from "@/components/admin-ui";
import { loadAdmin } from "@/lib/admin-data";
import { STATUS_LABELS } from "@/lib/content-messages";

const PAGE_SIZE = 20;
const STATUSES = Object.keys(STATUS_LABELS) as MessageStatus[];

const one = (value: string | string[] | undefined) =>
  typeof value === "string" && value !== "" ? value : undefined;

const date = (iso: string) => new Date(iso).toLocaleDateString();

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
      <Page title="Messages">
        <Unavailable status={failure.status} code={failure.code} />
      </Page>
    );
  }
  const canCreate = me.ok && me.data.permissions.includes("content.submit");
  const { counts } = overview.data;
  const pages = Math.max(1, Math.ceil(list.data.total / PAGE_SIZE));
  const tiles: [string, number][] = [
    ["Drafts", counts.drafts],
    ["In review", counts.pendingReview],
    ["Changes requested", counts.changesRequested],
    ["Approved", counts.approved],
    ["Published", counts.published],
    ["Archived", counts.archived],
  ];

  return (
    <Page
      title="Messages"
      intro="Sermons: write, review and publish. Only published messages appear on the public site."
    >
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {tiles.map(([name, value]) => (
          <div key={name} className="rounded-xl border bg-card p-4">
            <p className="text-2xl font-semibold">{value}</p>
            <p className="text-xs text-muted-foreground">{name}</p>
          </div>
        ))}
      </div>

      <Card title="All messages">
        <form
          action="/content"
          role="search"
          className="flex flex-wrap items-end gap-3"
        >
          <label className="flex flex-col gap-1 text-xs font-medium">
            Search
            <input
              name="q"
              defaultValue={q}
              className={inputClass}
              maxLength={100}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium">
            Status
            <select
              name="status"
              defaultValue={status ?? ""}
              className={inputClass}
            >
              <option value="">Any</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABELS[s]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2 pb-1.5 text-sm">
            <input
              type="checkbox"
              name="mine"
              value="true"
              defaultChecked={mine}
            />
            Mine only
          </label>
          <button type="submit" className={secondaryButtonClass}>
            Filter
          </button>
          {canCreate && (
            <Link href="/content/new" className={`${buttonClass} ml-auto`}>
              New message
            </Link>
          )}
        </form>

        {list.data.items.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {q !== undefined || status !== undefined || mine
              ? "No messages match."
              : "No messages yet."}
          </p>
        ) : (
          <ul className="divide-y">
            {list.data.items.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-center gap-3 py-3"
              >
                <div className="min-w-0 flex-1">
                  <Link
                    href={`/content/${item.id}`}
                    className="font-medium underline-offset-4 hover:underline"
                  >
                    {item.title}
                  </Link>
                  <p className="text-xs text-muted-foreground">
                    {item.author.name ?? "Unknown author"} · updated{" "}
                    {date(item.updatedAt)}
                  </p>
                </div>
                <Badge>{STATUS_LABELS[item.status]}</Badge>
                {item.hasUnpublishedChanges && (
                  <Badge tone="warning">Edited since publishing</Badge>
                )}
              </li>
            ))}
          </ul>
        )}

        {pages > 1 && (
          <nav
            aria-label="Pagination"
            className="flex items-center justify-between text-sm"
          >
            {page > 1 ? (
              <Link
                href={link({
                  q,
                  status,
                  mine: mine ? "true" : undefined,
                  page: page - 1,
                })}
                className={secondaryButtonClass}
              >
                Previous
              </Link>
            ) : (
              <span />
            )}
            <span className="text-muted-foreground">
              Page {page} of {pages} · {list.data.total} messages
            </span>
            {page < pages ? (
              <Link
                href={link({
                  q,
                  status,
                  mine: mine ? "true" : undefined,
                  page: page + 1,
                })}
                className={secondaryButtonClass}
              >
                Next
              </Link>
            ) : (
              <span />
            )}
          </nav>
        )}
      </Card>
    </Page>
  );
}
