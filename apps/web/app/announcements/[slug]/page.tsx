import { MessageBody } from "@repo/ui/components/message-body";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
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
    <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
      <nav aria-label="Breadcrumb" className="text-sm">
        <Link href="/announcements" className="underline underline-offset-4">
          ← All announcements
        </Link>
      </nav>
      <article className="space-y-5">
        <header className="space-y-2">
          <h1 className="text-3xl font-semibold tracking-tight text-balance">
            {item.title}
          </h1>
          <p className="text-muted-foreground">
            <time dateTime={item.publishedAt}>
              {formatDate(item.publishedAt)}
            </time>
          </p>
        </header>
        <MessageBody body={item.body} />
      </article>
    </main>
  );
}
