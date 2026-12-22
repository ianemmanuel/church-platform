import { MessageBody } from "@repo/ui/components/message-body";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DateTile } from "@/components/announcement-list";
import { BackLink, PageMain } from "@/components/page";
import { formatDate, getAnnouncement } from "@/lib/content";

type Params = Promise<{ slug: string }>;

export async function generateMetadata({
  params,
}: {
  params: Params;
}): Promise<Metadata> {
  const item = await getAnnouncement((await params).slug).catch(() => null);
  return { title: item?.title ?? "Announcement" };
}

export default async function AnnouncementPage({ params }: { params: Params }) {
  const item = await getAnnouncement((await params).slug);
  if (item === null) notFound();

  return (
    <PageMain>
      <nav aria-label="Breadcrumb">
        <BackLink href="/announcements">All announcements</BackLink>
      </nav>
      <article className="mt-6">
        <header className="flex flex-col-reverse gap-5 border-b pb-8 sm:flex-row sm:items-center">
          <div className="flex-1 space-y-2">
            <h1 className="font-serif text-4xl leading-[1.1] font-medium tracking-tight text-balance sm:text-5xl">
              {item.title}
            </h1>
            <p className="text-muted-foreground">
              Posted{" "}
              <time dateTime={item.publishedAt}>
                {formatDate(item.publishedAt)}
              </time>
            </p>
          </div>
          <DateTile iso={item.publishedAt} />
        </header>
        <div className="mt-9 max-w-[39rem]">
          <MessageBody body={item.body} />
        </div>
      </article>
    </PageMain>
  );
}
