import { plainText } from "@repo/content";
import type { PublicAnnouncement } from "@repo/types";
import { cn } from "@repo/ui/lib/utils";
import { ArrowRightIcon, MegaphoneIcon } from "lucide-react";
import Link from "next/link";
import { formatDate, formatShortDate } from "@/lib/content";

/**
 * When an announcement was posted, said in words. The API has no event date,
 * so this must never look like the day something takes place.
 */
export function PostedOn({
  iso,
  short = false,
}: {
  iso: string;
  short?: boolean;
}) {
  return (
    <p className="text-sm text-muted-foreground">
      Posted on{" "}
      <time dateTime={iso}>
        {short ? formatShortDate(iso) : formatDate(iso)}
      </time>
    </p>
  );
}

export function AnnouncementList({
  items,
  heading: Heading = "h2",
}: {
  items: PublicAnnouncement[];
  heading?: "h2" | "h3";
}) {
  return (
    <ul
      className={cn(
        "grid gap-4 md:gap-5",
        items.length >= 2 && "md:grid-cols-2",
        items.length === 3 && "lg:grid-cols-3",
      )}
    >
      {items.map((item) => (
        <li
          key={item.slug}
          className="group relative flex gap-4 rounded-xl border bg-ivory p-5 transition-[transform,box-shadow] duration-(--duration-slow) ease-calm focus-within:ring-[3px] focus-within:ring-ring hover:-translate-y-1 hover:shadow-raised sm:p-6"
        >
          <span
            aria-hidden
            className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-ivory-deep text-gold-strong"
          >
            <MegaphoneIcon className="size-5" />
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <Heading className="leading-snug font-semibold tracking-tight text-balance">
              <Link
                href={`/announcements/${item.slug}`}
                className="outline-none after:absolute after:inset-0"
              >
                {item.title}
              </Link>
            </Heading>
            <p className="line-clamp-3 text-sm leading-relaxed">
              {plainText(item.body)}
            </p>
            <div className="mt-auto flex items-center justify-between gap-3 pt-1.5">
              <PostedOn iso={item.publishedAt} short />
              <ArrowRightIcon
                aria-hidden
                className="size-4 shrink-0 text-gold-strong transition-transform duration-(--duration-base) ease-calm group-hover:translate-x-1"
              />
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}
