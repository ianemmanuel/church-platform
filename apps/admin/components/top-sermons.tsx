import type { AnalyticsResponse } from "@repo/types";
import Image from "next/image";
import { number } from "@/components/stat-card";

/** A ranked list, with each sermon's cover where it has one. */
export function TopSermons({
  items,
}: {
  items: AnalyticsResponse["topSermons"];
}) {
  return (
    <ol className="-my-1 divide-y">
      {items.map((item, index) => (
        <li key={item.slug} className="flex items-center gap-3.5 py-3">
          <span
            aria-hidden
            className="w-4 shrink-0 text-center text-sm font-semibold text-muted-foreground tabular-nums"
          >
            {index + 1}
          </span>
          {item.coverUrl !== null && (
            <span className="relative aspect-video w-18 shrink-0 overflow-hidden rounded-md bg-muted">
              <Image
                src={item.coverUrl}
                alt=""
                fill
                unoptimized
                className="object-cover"
              />
            </span>
          )}
          <div className="min-w-0 flex-1 text-sm">
            <p className="line-clamp-2 leading-snug font-medium">
              {item.title}
            </p>
            <p className="mt-0.5 text-muted-foreground tabular-nums">
              {number(item.views)} {item.views === 1 ? "view" : "views"},{" "}
              {number(item.reads)} {item.reads === 1 ? "read" : "reads"}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}
