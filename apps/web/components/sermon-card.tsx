import type { PublicMessageListItem } from "@repo/types";
import { scriptureLabel } from "@repo/ui/lib/scripture";
import { cn } from "@repo/ui/lib/utils";
import { BookOpenIcon } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { formatShortDate } from "@/lib/content";

const ART = ["cover-art-night", "cover-art-dawn", "cover-art-dusk"] as const;

/** Stable per sermon, so a card never changes its look between visits. */
const artFor = (slug: string) =>
  ART[[...slug].reduce((sum, c) => sum + c.charCodeAt(0), 0) % ART.length] ??
  ART[0];

/**
 * The sermon's cover, or title artwork when it has none. Covers are private,
 * short-lived signed URLs, so next/image shows them without its optimizer.
 */
export function SermonCover({
  sermon,
  preload = false,
  className,
}: {
  sermon: Pick<PublicMessageListItem, "slug" | "title" | "cover">;
  preload?: boolean;
  className?: string;
}) {
  if (sermon.cover !== null) {
    return (
      <Image
        src={sermon.cover.url}
        alt={sermon.cover.alt}
        fill
        unoptimized
        preload={preload}
        fetchPriority={preload ? "high" : "auto"}
        className={cn("object-cover", className)}
      />
    );
  }
  return (
    <span
      aria-hidden
      className={cn(
        "absolute inset-0 flex items-center p-6 pb-9 font-serif text-2xl leading-[1.12] font-medium text-balance",
        artFor(sermon.slug),
        className,
      )}
    >
      <span className="line-clamp-3">{sermon.title}</span>
    </span>
  );
}

export function SermonCard({
  sermon,
  heading: Heading = "h2",
  excerpt = false,
}: {
  sermon: PublicMessageListItem;
  heading?: "h2" | "h3";
  excerpt?: boolean;
}) {
  return (
    <li className="group relative flex flex-col transition-transform duration-(--duration-slow) ease-calm hover:-translate-y-1">
      <div className="relative aspect-video overflow-hidden rounded-xl bg-ivory-deep shadow-resting transition-shadow duration-(--duration-slow) ease-calm group-focus-within:ring-[3px] group-focus-within:ring-ring group-hover:shadow-raised">
        <SermonCover
          sermon={sermon}
          className="transition-transform duration-(--duration-reveal) ease-calm group-hover:scale-[1.03]"
        />
        <span className="absolute right-2.5 bottom-2.5 inline-flex items-center gap-1.5 rounded-md bg-primary/85 px-2 py-1 text-xs font-medium text-primary-foreground tabular-nums">
          <BookOpenIcon aria-hidden className="size-3.5" />
          {sermon.readingMinutes} min read
        </span>
      </div>
      <div className="flex flex-1 flex-col px-1 pt-4">
        <Heading className="text-[1.0625rem] leading-snug font-semibold tracking-tight text-balance">
          <Link
            href={`/sermons/${sermon.slug}`}
            className="outline-none after:absolute after:inset-0"
          >
            {sermon.title}
          </Link>
        </Heading>
        {sermon.scripture.length > 0 && (
          <p className="mt-1.5 text-sm font-medium text-gold-strong">
            {sermon.scripture.map(scriptureLabel).join(", ")}
          </p>
        )}
        {excerpt && (
          <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-muted-foreground">
            {sermon.excerpt}
          </p>
        )}
        <p className="mt-2 text-sm text-muted-foreground">
          <time dateTime={sermon.publishedAt}>
            {formatShortDate(sermon.publishedAt)}
          </time>
          {", "}
          {sermon.authorName}
        </p>
      </div>
    </li>
  );
}
