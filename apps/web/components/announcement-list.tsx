import type { PublicAnnouncement } from "@repo/types";
import { cn } from "@repo/ui/lib/utils";
import Link from "next/link";
import { dateParts, formatDate } from "@/lib/content";

/** The day an announcement was published, drawn like a calendar leaf. */
export function DateTile({ iso }: { iso: string }) {
  const { month, day } = dateParts(iso);
  return (
    <span
      aria-hidden
      className="flex size-16 shrink-0 flex-col items-center justify-center rounded-lg bg-ivory-deep"
    >
      <span className="text-xs font-semibold tracking-wider text-gold-strong uppercase">
        {month}
      </span>
      <span className="text-2xl leading-tight font-semibold tabular-nums">
        {day}
      </span>
    </span>
  );
}

export function AnnouncementList({
  items,
  heading: Heading = "h2",
  className,
}: {
  items: PublicAnnouncement[];
  heading?: "h2" | "h3";
  className?: string;
}) {
  return (
    <ul className={cn("grid gap-4", className)}>
      {items.map((item) => (
        <li
          key={item.slug}
          className="group relative flex items-center gap-5 rounded-xl border bg-ivory p-4 transition-[transform,box-shadow] duration-(--duration-slow) ease-calm focus-within:ring-[3px] focus-within:ring-ring/60 hover:-translate-y-1 hover:shadow-raised sm:p-5"
        >
          <DateTile iso={item.publishedAt} />
          <div className="min-w-0">
            <Heading className="leading-snug font-semibold tracking-tight text-balance">
              <Link
                href={`/announcements/${item.slug}`}
                className="outline-none after:absolute after:inset-0"
              >
                {item.title}
              </Link>
            </Heading>
            <p className="mt-1 text-sm text-muted-foreground">
              Posted{" "}
              <time dateTime={item.publishedAt}>
                {formatDate(item.publishedAt)}
              </time>
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}
