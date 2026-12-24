import { auth } from "@clerk/nextjs/server";
import type { AdminAnnouncementListResponse } from "@repo/types";
import { Badge } from "@repo/ui/components/badge";
import { Button } from "@repo/ui/components/button";
import { EmptyState } from "@repo/ui/components/empty-state";
import { Pager } from "@repo/ui/components/pager";
import {
  ChevronRightIcon,
  MegaphoneIcon,
  PlusIcon,
  EyeIcon,
} from "lucide-react";
import Link from "next/link";
import { Card, Page, Unavailable } from "@/components/admin-ui";
import { StatusBadge } from "@/components/status-badge";
import { loadAdmin } from "@/lib/admin-data";
import { ago } from "@/lib/format";

export default async function AnnouncementsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await auth.protect();
  const raw = (await searchParams)["page"];
  const page = Math.max(
    Number.parseInt(typeof raw === "string" ? raw : "1", 10) || 1,
    1,
  );
  const list = await loadAdmin<AdminAnnouncementListResponse>(
    `/v1/admin/announcements?page=${page}&pageSize=20`,
  );
  if (!list.ok) {
    return (
      <Page title="Announcements">
        <Unavailable status={list.status} code={list.code} />
      </Page>
    );
  }
  const pages = Math.max(1, Math.ceil(list.data.total / 20));

  return (
    <Page
      title="Announcements"
      intro="Church news for the public site."
      action={
        <Button asChild>
          <Link href="/announcements/new">
            <PlusIcon aria-hidden />
            New announcement
          </Link>
        </Button>
      }
    >
      <Card title="All announcements">
        {list.data.items.length === 0 ? (
          <EmptyState icon={<MegaphoneIcon />} title="No announcements yet">
            Church news you write appears here.
          </EmptyState>
        ) : (
          <ul className="-my-2 divide-y">
            {list.data.items.map((item) => (
              <li
                key={item.id}
                className="group relative flex flex-wrap items-center gap-x-4 gap-y-2 py-4"
              >
                <div className="min-w-0 flex-1 basis-64">
                  <Link
                    href={`/announcements/${item.id}`}
                    prefetch={false}
                    className="font-medium outline-none group-hover:text-link after:absolute after:inset-0 after:rounded-md focus-visible:after:ring-[3px] focus-visible:after:ring-ring"
                  >
                    {item.title}
                  </Link>
                  <p className="mt-0.5 text-sm text-muted-foreground">
                    Updated {ago(item.updatedAt)}
                  </p>
                </div>
                <span className="flex flex-wrap items-center gap-1.5">
                  {item.isLive && (
                    <Badge variant="info">
                      <EyeIcon aria-hidden />
                      Visible now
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
          href={(target) => `/announcements?page=${target}`}
        />
      </Card>
    </Page>
  );
}
