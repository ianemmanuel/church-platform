import { canonical } from "@/lib/seo";
import { MessageBody } from "@repo/ui/components/message-body";
import { BackLink } from "@repo/ui/components/links";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PostedOn } from "@/components/announcement-list";
import { PageMain } from "@/components/page";
import { getAnnouncement } from "@/lib/content";

type Params = Promise<{ slug: string }>;

export async function generateMetadata({
  params,
}: {
  params: Params;
}): Promise<Metadata> {
  const item = await getAnnouncement((await params).slug).catch(() => null);
  if (item === null) return { title: "Announcement" };
  return { title: item.title, ...canonical(`/announcements/${item.slug}`) };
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
        <header className="space-y-3 border-b pb-8">
          <h1 className="font-serif text-4xl leading-[1.1] font-medium tracking-tight text-balance sm:text-5xl">
            {item.title}
          </h1>
          <PostedOn iso={item.publishedAt} />
        </header>
        <div className="mt-9 max-w-[39rem]">
          <MessageBody body={item.body} />
        </div>
      </article>
    </PageMain>
  );
}
