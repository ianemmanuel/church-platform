import { MessageBody } from "@repo/ui/components/message-body";
import { scriptureLabel } from "@repo/ui/lib/scripture";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AddNoteLink } from "@/components/add-note-link";
import { Discussion } from "@/components/discussion";
import { EngagementTracker } from "@/components/engagement-tracker";
import { formatDate, getSermon } from "@/lib/content";

type Params = Promise<{ slug: string }>;

export async function generateMetadata({
  params,
}: {
  params: Params;
}): Promise<Metadata> {
  const { slug } = await params;
  // A failure here must not break the page: the page itself reports it.
  const sermon = await getSermon(slug).catch(() => null);
  if (sermon === null) return { title: "Sermon not found" };
  return {
    title: sermon.title,
    description: sermon.excerpt,
    authors: [{ name: sermon.authorName }],
    openGraph: {
      type: "article",
      title: sermon.title,
      description: sermon.excerpt,
      publishedTime: sermon.publishedAt,
      authors: [sermon.authorName],
      tags: sermon.topics.map((t) => t.name),
      ...(sermon.cover === null ? {} : { images: [{ url: sermon.cover.url }] }),
    },
    twitter: {
      card: sermon.cover === null ? "summary" : "summary_large_image",
      title: sermon.title,
      description: sermon.excerpt,
    },
  };
}

export default async function SermonPage({ params }: { params: Params }) {
  const { slug } = await params;
  const sermon = await getSermon(slug);
  if (sermon === null) notFound();

  return (
    <main className="mx-auto max-w-3xl px-6 py-12">
      <nav aria-label="Breadcrumb" className="mb-6 text-sm">
        <Link href="/sermons" className="underline underline-offset-4">
          ← All sermons
        </Link>
      </nav>
      <article>
        <header className="space-y-4">
          <h1 className="text-4xl font-semibold tracking-tight text-balance">
            {sermon.title}
          </h1>
          <p className="text-muted-foreground">
            <time dateTime={sermon.publishedAt}>
              {formatDate(sermon.publishedAt)}
            </time>
            {" · "}
            {sermon.authorName}
            {" · "}
            {sermon.readingMinutes} min read
          </p>
          {sermon.scripture.length > 0 && (
            <p className="font-medium">
              <span className="sr-only">Scripture: </span>
              {sermon.scripture.map(scriptureLabel).join(" · ")}
            </p>
          )}
          <p className="text-xl leading-relaxed text-muted-foreground">
            {sermon.excerpt}
          </p>
        </header>
        {sermon.cover !== null && (
          <figure className="my-8 overflow-hidden rounded-xl bg-muted">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={sermon.cover.url}
              alt={sermon.cover.alt}
              width={sermon.cover.width ?? undefined}
              height={sermon.cover.height ?? undefined}
              decoding="async"
              className="h-auto w-full object-cover"
            />
          </figure>
        )}
        <MessageBody body={sermon.body} />
        <EngagementTracker
          slug={sermon.slug}
          readingMinutes={sermon.readingMinutes}
        />
        <div className="mt-8">
          <AddNoteLink sermon={sermon.slug} />
        </div>
        {sermon.topics.length > 0 && (
          <footer className="mt-10 border-t pt-6">
            <h2 className="mb-3 text-sm font-medium text-muted-foreground">
              Topics
            </h2>
            <ul className="flex flex-wrap gap-2">
              {sermon.topics.map((topic) => (
                <li key={topic.slug}>
                  <Link
                    href={`/sermons?topic=${topic.slug}`}
                    className="rounded-full border px-3 py-1 text-sm hover:bg-accent"
                  >
                    {topic.name}
                  </Link>
                </li>
              ))}
            </ul>
          </footer>
        )}
      </article>
      <div className="mt-12 border-t pt-8">
        <Discussion slug={sermon.slug} />
      </div>
    </main>
  );
}
