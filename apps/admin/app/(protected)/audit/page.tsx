import { auth } from "@clerk/nextjs/server";
import type { AuditListResponse } from "@repo/types";
import { Button } from "@repo/ui/components/button";
import { EmptyState } from "@repo/ui/components/empty-state";
import { Input } from "@repo/ui/components/input";
import { NativeSelect } from "@repo/ui/components/native-select";
import { Pager } from "@repo/ui/components/pager";
import { ScrollTextIcon } from "lucide-react";
import Link from "next/link";
import { Card, Page, Unavailable } from "@/components/admin-ui";
import { loadAdmin } from "@/lib/admin-data";
import {
  actorName,
  AUDIT_ACTIONS,
  AUDIT_TARGETS,
  metadataRows,
} from "@/lib/audit";
import { formatTime } from "@/lib/format";

export const metadata = { title: "Audit log" };

const PAGE_SIZE = 25;
const FILTERS = ["action", "actorId", "from", "to"] as const;
type Filters = Partial<Record<(typeof FILTERS)[number], string>>;

function link(filters: Filters, page: number) {
  const query = new URLSearchParams(filters);
  if (page > 1) query.set("page", String(page));
  const text = query.toString();
  return text === "" ? "/audit" : `/audit?${text}`;
}

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await auth.protect();
  const raw = await searchParams;
  const filters: Filters = {};
  for (const name of FILTERS) {
    const value = raw[name];
    if (typeof value === "string" && value !== "") filters[name] = value;
  }
  const page = Math.max(
    Number.parseInt(String(raw["page"] ?? "1"), 10) || 1,
    1,
  );
  const query = new URLSearchParams(filters);
  query.set("page", String(page));
  query.set("pageSize", String(PAGE_SIZE));

  // The API decides who may read this; the page only shows its answer.
  const list = await loadAdmin<AuditListResponse>(
    `/v1/admin/audit-events?${query.toString()}`,
  );
  if (!list.ok) {
    return (
      <Page title="Audit log">
        <Unavailable status={list.status} code={list.code} />
      </Page>
    );
  }
  const { items, total, actions, actors } = list.data;
  const filtered = Object.keys(filters).length > 0;

  return (
    <Page
      title="Audit log"
      intro="Who changed roles, accounts and published content. Entries cannot be edited or deleted. Times and date filters are in UTC."
    >
      <Card title="Entries">
        <form
          action="/audit"
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_auto_auto_auto] lg:items-end"
        >
          <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
            Action
            <NativeSelect name="action" defaultValue={filters.action ?? ""}>
              <option value="">Any action</option>
              {actions.map((action) => (
                <option key={action} value={action}>
                  {AUDIT_ACTIONS[action] ?? action}
                </option>
              ))}
            </NativeSelect>
          </label>
          <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
            Person
            <NativeSelect name="actorId" defaultValue={filters.actorId ?? ""}>
              <option value="">Anyone</option>
              {actors.map((actor) => (
                <option key={actor.userId} value={actor.userId}>
                  {actor.name ?? "Unnamed account"}
                </option>
              ))}
            </NativeSelect>
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            From
            <Input type="date" name="from" defaultValue={filters.from} />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            To
            <Input type="date" name="to" defaultValue={filters.to} />
          </label>
          <div className="flex items-center gap-3">
            <Button type="submit" variant="outline">
              Filter
            </Button>
            {filtered && (
              <Button asChild variant="link" className="text-link">
                <Link href="/audit">Clear</Link>
              </Button>
            )}
          </div>
        </form>

        {items.length === 0 ? (
          <EmptyState
            icon={<ScrollTextIcon />}
            title={filtered ? "No entries match" : "Nothing recorded yet"}
          >
            {filtered
              ? "Try another action, person or date range."
              : "Changes to roles, accounts and published content appear here."}
          </EmptyState>
        ) : (
          <ol className="-mb-2 divide-y text-sm">
            {items.map((event) => (
              <li key={event.id} className="space-y-1.5 py-4">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <p className="font-medium">
                    {AUDIT_ACTIONS[event.action] ?? event.action}
                  </p>
                  <time
                    dateTime={event.occurredAt}
                    className="text-muted-foreground tabular-nums"
                  >
                    {formatTime(event.occurredAt)}
                  </time>
                </div>
                <p className="break-words text-muted-foreground">
                  {actorName(event)} · {AUDIT_TARGETS[event.target.type]}
                  {event.target.label !== null && `: ${event.target.label}`}
                </p>
                <details>
                  <summary className="inline-flex min-h-11 cursor-pointer items-center rounded-md text-link outline-none focus-visible:ring-[3px] focus-visible:ring-ring md:min-h-8">
                    Details
                  </summary>
                  <dl className="mt-1 grid gap-x-4 gap-y-1 rounded-lg bg-muted p-3 sm:grid-cols-[max-content_1fr]">
                    {[
                      ...metadataRows(event),
                      ["target id", event.target.id ?? "none"],
                      ["actor id", event.actor?.userId ?? "none"],
                      ["request id", event.requestId ?? "none"],
                    ].map(([key, value]) => (
                      <div key={key} className="contents">
                        <dt className="font-medium">{key}</dt>
                        <dd className="min-w-0 break-all text-muted-foreground">
                          {value}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </details>
              </li>
            ))}
          </ol>
        )}

        <Pager
          page={page}
          pages={Math.max(1, Math.ceil(total / PAGE_SIZE))}
          detail={`${total} entries`}
          href={(target) => link(filters, target)}
        />
      </Card>
    </Page>
  );
}
