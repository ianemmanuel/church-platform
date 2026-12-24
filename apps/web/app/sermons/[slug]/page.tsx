import { absoluteUrl, canonical } from "@/lib/seo";
import { MessageBody } from "@repo/ui/components/message-body";
import { Button } from "@repo/ui/components/button";
import { scriptureLabel } from "@repo/ui/lib/scripture";
import { BackLink } from "@repo/ui/components/links";
import { MessageCircleIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AddNoteLink } from "@/components/add-note-link";
import { BookmarkButton } from "@/components/bookmark-button";
import { Discussion } from "@/components/discussion";
import { EngagementTracker } from "@/components/engagement-tracker";
import { PageMain } from "@/components/page";
import { SermonCover } from "@/components/sermon-card";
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
  // A lasting address when the site's own is known.
  const coverUrl =
    absoluteUrl(`/sermons/${sermon.slug}/cover`) ?? sermon.cover?.url;
  return {
    title: sermon.title,
    ...canonical(`/sermons/${sermon.slug}`),
    description: sermon.excerpt,
    authors: [{ name: sermon.authorName }],
    openGraph: {
      type: "article",
      title: sermon.title,
      description: sermon.excerpt,
      publishedTime: sermon.publishedAt,
      authors: [sermon.authorName],
      tags: sermon.topics.map((t) => t.name),
      ...(sermon.cover === null || coverUrl === undefined
        ? {}
        : { images: [{ url: coverUrl, alt: sermon.cover.alt }] }),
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
    <PageMain width="wide">
      <article>
        <header className="mx-auto max-w-3xl text-center">
          <nav aria-label="Breadcrumb">
            <BackLink href="/sermons">All sermons</BackLink>
          </nav>
          {sermon.scripture.length > 0 && (
            <p className="mt-7 font-medium text-gold-strong">
              <span className="sr-only">Scripture: </span>
              {sermon.scripture.map(scriptureLabel).join(", ")}
            </p>
          )}
          <h1 className="mt-3 font-serif text-4xl leading-[1.08] font-medium tracking-tight text-balance sm:text-5xl lg:text-display">
            {sermon.title}
          </h1>
          <p className="mx-auto mt-5 max-w-2xl font-serif text-xl leading-relaxed text-pretty text-muted-foreground italic">
            {sermon.excerpt}
          </p>
          <p className="mt-6 flex flex-wrap items-center justify-center gap-x-5 gap-y-1 text-sm text-muted-foreground">
            <span className="font-medium text-foreground">
              {sermon.authorName}
            </span>
            <time dateTime={sermon.publishedAt}>
              {formatDate(sermon.publishedAt)}
            </time>
            <span>{sermon.readingMinutes} min read</span>
          </p>
        </header>
        {sermon.cover !== null && (
          <figure className="relative mx-auto mt-10 aspect-video max-w-5xl overflow-hidden rounded-xl bg-ivory-deep shadow-raised sm:mt-12">
            <SermonCover sermon={sermon} preload />
          </figure>
        )}
        <div className="mx-auto mt-10 max-w-[39rem] sm:mt-14">
          {sermon.cover === null && (
            <hr className="mx-auto mb-12 w-24 border-gold/60" />
          )}
          <MessageBody body={sermon.body} />
          <EngagementTracker
            slug={sermon.slug}
            readingMinutes={sermon.readingMinutes}
          />
        </div>
        <footer className="mx-auto mt-12 max-w-[39rem] space-y-7 border-t pt-7">
          {sermon.topics.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="mr-1 text-sm font-medium text-muted-foreground">
                Topics
              </h2>
              <ul className="flex flex-wrap gap-2">
                {sermon.topics.map((topic) => (
                  <li key={topic.slug}>
                    <Link
                      href={`/sermons?topic=${topic.slug}`}
                      className="inline-flex min-h-11 items-center rounded-full border border-border-strong bg-card px-4 text-sm font-medium transition-colors outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring md:min-h-9"
                    >
                      {topic.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {/* What a reader can do with this sermon. A like button, once the
              API supports it, belongs first in this row. */}
          <div className="flex flex-wrap items-center gap-3">
            <Button asChild variant="outline">
              <a href="#discussion">
                <MessageCircleIcon aria-hidden />
                Join the discussion
              </a>
            </Button>
            <BookmarkButton slug={sermon.slug} />
            <AddNoteLink sermon={sermon.slug} />
          </div>
        </footer>
      </article>
      <div className="mx-auto mt-14 max-w-[44rem] rounded-xl border bg-ivory/70 px-5 py-8 sm:px-9 sm:py-10">
        <Discussion slug={sermon.slug} />
      </div>
    </PageMain>
  );
}
