import Link from "next/link";
import { AnnouncementList } from "@/components/announcement-list";
import { listAnnouncements } from "@/lib/content";
import { parsePage } from "@/lib/search-params";

export const metadata = {
  title: "Announcements",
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
    <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
      <h1 className="text-3xl font-semibold tracking-tight">Announcements</h1>
      {list.total === 0 && <p>There are no announcements at the moment.</p>}
      {list.total > 0 && list.items.length === 0 && (
        <p>
          There is nothing on this page.{" "}
          <Link href="/announcements" className="underline">
            Go to the first page
          </Link>
        </p>
      )}
      <AnnouncementList items={list.items} />
      {pages > 1 && page <= pages && (
        <nav aria-label="Pagination" className="flex justify-between text-sm">
          {page > 1 ? (
            <Link
              href={`/announcements?page=${page - 1}`}
              className="underline"
            >
              ← Newer
            </Link>
          ) : (
            <span />
          )}
          {page < pages && (
            <Link
              href={`/announcements?page=${page + 1}`}
              className="underline"
            >
              Older →
            </Link>
          )}
        </nav>
      )}
    </main>
  );
}
