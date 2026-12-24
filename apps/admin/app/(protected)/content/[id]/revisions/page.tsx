import { auth } from "@clerk/nextjs/server";
import type { RevisionListResponse } from "@repo/types";
import { Badge } from "@repo/ui/components/badge";
import { EmptyState } from "@repo/ui/components/empty-state";
import { linkClass } from "@repo/ui/components/links";
import { HistoryIcon } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, Page, Unavailable } from "@/components/admin-ui";
import { StatusBadge } from "@/components/status-badge";
import { loadAdmin } from "@/lib/admin-data";
import { formatTime } from "@/lib/format";

export const metadata = { title: "Revision history" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export default async function RevisionsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await auth.protect();
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const list = await loadAdmin<RevisionListResponse>(
    `/v1/admin/content/messages/${id}/revisions`,
  );
  if (!list.ok) {
    if (list.status === 404) notFound();
    return (
      <Page title="Revision history">
        <Unavailable status={list.status} code={list.code} />
      </Page>
    );
  }
  const { currentTitle, currentStatus, items } = list.data;
  return (
    <Page
      title="Revision history"
      back={{ href: `/content/${id}`, label: "Back to the sermon" }}
      badge={<StatusBadge status={currentStatus} />}
      intro={`${currentTitle || "Untitled sermon"}. A revision is saved each time the sermon is published, and never changes.`}
    >
      <Card title="Published revisions">
        {items.length === 0 ? (
          <EmptyState icon={<HistoryIcon />} title="No revisions yet">
            The first one is saved when the sermon is published.
          </EmptyState>
        ) : (
          <ol className="-my-2 divide-y text-sm">
            {items.map((revision) => (
              <li
                key={revision.number}
                className="flex flex-wrap items-center gap-x-4 gap-y-2 py-4"
              >
                <div className="min-w-0 flex-1 basis-64">
                  <Link
                    href={`/content/${id}/revisions/${revision.number}`}
                    prefetch={false}
                    className={linkClass}
                  >
                    Revision {revision.number}: {revision.title}
                  </Link>
                  <p className="mt-0.5 text-muted-foreground">
                    By {revision.authorName} · published{" "}
                    {formatTime(revision.publishedAt)}
                    {revision.publishedByName !== null &&
                      ` by ${revision.publishedByName}`}
                  </p>
                </div>
                <Badge variant={revision.isLive ? "info" : "muted"}>
                  {revision.isLive ? "Live on the site" : "Historical"}
                </Badge>
              </li>
            ))}
          </ol>
        )}
      </Card>
    </Page>
  );
}
