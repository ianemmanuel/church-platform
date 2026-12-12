import type { PublicAnnouncement } from "@repo/types";
import Link from "next/link";
import { formatDate } from "@/lib/content";

export function AnnouncementList({ items }: { items: PublicAnnouncement[] }) {
  return (
    <ul className="space-y-3">
      {items.map((item) => (
        <li
          key={item.slug}
          className="relative space-y-1 rounded-xl border bg-card p-4 focus-within:ring-2 focus-within:ring-ring hover:bg-accent/40"
        >
          <h3 className="font-semibold">
            <Link
              href={`/announcements/${item.slug}`}
              className="after:absolute after:inset-0 focus:outline-none"
            >
              {item.title}
            </Link>
          </h3>
          <p className="text-sm text-muted-foreground">
            <time dateTime={item.publishedAt}>
              {formatDate(item.publishedAt)}
            </time>
          </p>
        </li>
      ))}
    </ul>
  );
}
