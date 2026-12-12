import type { PublicMessageListItem } from "@repo/types";
import { scriptureLabel } from "@repo/ui/lib/scripture";
import Link from "next/link";
import { formatDate } from "@/lib/content";

export function SermonCard({ sermon }: { sermon: PublicMessageListItem }) {
  return (
    <li className="group relative flex flex-col gap-4 rounded-xl border bg-card p-4 text-card-foreground transition-colors focus-within:ring-2 focus-within:ring-ring hover:bg-accent/40 sm:flex-row">
      {sermon.cover !== null && (
        <div className="aspect-video w-full shrink-0 overflow-hidden rounded-lg bg-muted sm:w-56">
          {/* Signed storage URL: next/image would need the project host
              allow-listed, and gains nothing for a private, short-lived URL. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={sermon.cover.url}
            alt={sermon.cover.alt}
            width={sermon.cover.width ?? undefined}
            height={sermon.cover.height ?? undefined}
            loading="lazy"
            decoding="async"
            className="size-full object-cover"
          />
        </div>
      )}
      <div className="min-w-0 space-y-2">
        <h2 className="text-xl font-semibold tracking-tight text-balance">
          <Link
            href={`/sermons/${sermon.slug}`}
            className="after:absolute after:inset-0 focus:outline-none"
          >
            {sermon.title}
          </Link>
        </h2>
        <p className="text-sm text-muted-foreground">
          <time dateTime={sermon.publishedAt}>
            {formatDate(sermon.publishedAt)}
          </time>
          {" · "}
          {sermon.authorName}
          {" · "}
          {sermon.readingMinutes} min read
        </p>
        <p className="leading-relaxed">{sermon.excerpt}</p>
        {sermon.scripture.length > 0 && (
          <p className="text-sm font-medium">
            {sermon.scripture.map(scriptureLabel).join(" · ")}
          </p>
        )}
      </div>
    </li>
  );
}
