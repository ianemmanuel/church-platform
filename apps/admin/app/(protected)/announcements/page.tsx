import { auth } from "@clerk/nextjs/server";
import type { AdminAnnouncementListResponse } from "@repo/types";
import Link from "next/link";
import {
  Badge,
  buttonClass,
  Card,
  Page,
  secondaryButtonClass,
  Unavailable,
} from "@/components/admin-ui";
import { loadAdmin } from "@/lib/admin-data";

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
    <Page title="Announcements" intro="Church news for the public site.">
      <Card title="All announcements">
        <Link
          href="/announcements/new"
          className={`${buttonClass} inline-block`}
        >
          New announcement
        </Link>
        {list.data.items.length === 0 ? (
          <p className="text-sm text-muted-foreground">No announcements yet.</p>
        ) : (
          <ul className="divide-y">
            {list.data.items.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-center gap-3 py-3"
              >
                <Link
                  href={`/announcements/${item.id}`}
                  className="min-w-0 flex-1 font-medium underline-offset-4 hover:underline"
                >
                  {item.title}
                </Link>
                {item.isLive && <Badge>visible now</Badge>}
                <Badge>{item.status.toLowerCase()}</Badge>
              </li>
            ))}
          </ul>
        )}
        {pages > 1 && (
          <nav aria-label="Pagination" className="flex gap-2">
            {page > 1 && (
              <Link
                href={`/announcements?page=${page - 1}`}
                className={secondaryButtonClass}
              >
                Previous
              </Link>
            )}
            {page < pages && (
              <Link
                href={`/announcements?page=${page + 1}`}
                className={secondaryButtonClass}
              >
                Next
              </Link>
            )}
          </nav>
        )}
      </Card>
    </Page>
  );
}
