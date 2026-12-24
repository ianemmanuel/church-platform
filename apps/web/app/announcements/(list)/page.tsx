import { canonical } from "@/lib/seo";
import { Button } from "@repo/ui/components/button";
import { EmptyState } from "@repo/ui/components/empty-state";
import { Pager } from "@repo/ui/components/pager";
import { MegaphoneIcon } from "lucide-react";
import Link from "next/link";
import { AnnouncementList } from "@/components/announcement-list";
import { PageMain, PageTitle } from "@/components/page";
import { listAnnouncements } from "@/lib/content";
import { parsePage } from "@/lib/search-params";

export const metadata = {
  title: "Announcements",
  ...canonical("/announcements"),
  description: "News from the church.",
};

export default async function AnnouncementsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const page = parsePage((await searchParams)["page"]);
  const list = await listAnnouncements(page);
  const pages = Math.max(1, Math.ceil(list.total / list.pageSize));

  return (
    <PageMain width="wide" className="space-y-10">
      <PageTitle title="Announcements" intro="News from the church." />
      {list.total === 0 && (
        <EmptyState
          framed
          icon={<MegaphoneIcon />}
          title="No announcements right now"
        >
          Church news will appear here when there is something to share.
        </EmptyState>
      )}
      {list.total > 0 && list.items.length === 0 && (
        <EmptyState
          framed
          icon={<MegaphoneIcon />}
          title="There is nothing on this page"
          action={
            <Button asChild variant="outline">
              <Link href="/announcements">Go to the first page</Link>
            </Button>
          }
        />
      )}
      {list.items.length > 0 && <AnnouncementList items={list.items} />}
      <Pager
        page={page}
        pages={pages}
        href={(target) => `/announcements?page=${target}`}
        previous="Newer"
        next="Older"
      />
    </PageMain>
  );
}
