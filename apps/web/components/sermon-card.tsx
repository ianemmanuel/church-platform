import type { PublicMessageListItem } from "@repo/types";
import { scriptureLabel } from "@repo/ui/lib/scripture";
import { cn } from "@repo/ui/lib/utils";
import { BookOpenIcon } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { formatShortDate } from "@/lib/format";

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
  action,
}: {
  sermon: PublicMessageListItem;
  heading?: "h2" | "h3";
  excerpt?: boolean;
  /** A control of its own, above the card's full-size link. */
  action?: ReactNode;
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
        <Heading className="text-base leading-snug font-semibold tracking-tight text-balance">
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
        {action && (
          <div className="relative z-10 mt-3 self-start">{action}</div>
        )}
      </div>
    </li>
  );
}

/** One sermon, shown large: a lone card would leave the row empty. */
function SermonFeature({
  sermon,
  heading: Heading,
  action,
}: {
  sermon: PublicMessageListItem;
  heading: "h2" | "h3";
  action?: ReactNode;
}) {
  return (
    <li className="group relative grid overflow-hidden rounded-xl border bg-card shadow-resting transition-shadow duration-(--duration-slow) ease-calm focus-within:ring-[3px] focus-within:ring-ring hover:shadow-raised md:grid-cols-[1.25fr_1fr]">
      <div className="relative aspect-video overflow-hidden bg-ivory-deep md:aspect-auto md:min-h-80">
        <SermonCover
          sermon={sermon}
          className="transition-transform duration-(--duration-reveal) ease-calm group-hover:scale-[1.03]"
        />
      </div>
      <div className="flex flex-col justify-center gap-3 p-6 sm:p-8 lg:p-10">
        {sermon.scripture.length > 0 && (
          <p className="text-sm font-medium text-gold-strong">
            {sermon.scripture.map(scriptureLabel).join(", ")}
          </p>
        )}
        <Heading className="font-serif text-2xl leading-tight font-medium tracking-tight text-balance sm:text-3xl">
          <Link
            href={`/sermons/${sermon.slug}`}
            className="outline-none after:absolute after:inset-0"
          >
            {sermon.title}
          </Link>
        </Heading>
        <p className="line-clamp-3 leading-relaxed text-pretty text-muted-foreground">
          {sermon.excerpt}
        </p>
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <span className="font-medium text-foreground">
            {sermon.authorName}
          </span>
          <time dateTime={sermon.publishedAt}>
            {formatShortDate(sermon.publishedAt)}
          </time>
          <span>{sermon.readingMinutes} min read</span>
        </p>
        {action && <div className="relative z-10 self-start">{action}</div>}
      </div>
    </li>
  );
}

/** Sermons in a row that suits how many there are. */
export function SermonGrid({
  sermons,
  heading = "h2",
  excerpt = false,
  columns = 3,
  action,
}: {
  sermons: readonly PublicMessageListItem[];
  heading?: "h2" | "h3";
  excerpt?: boolean;
  /** The most cards side by side on a wide screen. */
  columns?: 3 | 4;
  action?: (sermon: PublicMessageListItem) => ReactNode;
}) {
  const [only] = sermons;
  if (only !== undefined && sermons.length === 1) {
    return (
      <ul>
        <SermonFeature
          sermon={only}
          heading={heading}
          action={action?.(only)}
        />
      </ul>
    );
  }
  return (
    <ul
      className={cn(
        "grid gap-x-6 gap-y-10 sm:grid-cols-2",
        sermons.length >= 3 && "lg:grid-cols-3",
        columns === 4 && sermons.length >= 4 && "lg:grid-cols-4",
      )}
    >
      {sermons.map((sermon) => (
        <SermonCard
          key={sermon.slug}
          sermon={sermon}
          heading={heading}
          excerpt={excerpt}
          action={action?.(sermon)}
        />
      ))}
    </ul>
  );
}
