import { Button } from "@repo/ui/components/button";
import { ArrowLeftIcon, ArrowRightIcon } from "lucide-react";
import Link from "next/link";

/** Links to the pages before and after this one. */
export function Pager({
  page,
  pages,
  href,
  label = "Pagination",
  previous = "Previous",
  next = "Next",
  detail,
}: {
  page: number;
  pages: number;
  href: (page: number) => string;
  label?: string;
  previous?: string;
  next?: string;
  /** Said after "Page 1 of 3", for example a total. */
  detail?: string;
}) {
  if (pages <= 1 || page > pages) return null;
  return (
    <nav
      aria-label={label}
      className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 border-t pt-5"
    >
      <span>
        {page > 1 && (
          <Button asChild variant="outline">
            <Link rel="prev" href={href(page - 1)}>
              <ArrowLeftIcon aria-hidden />
              {previous}
            </Link>
          </Button>
        )}
      </span>
      <span className="text-center text-sm text-muted-foreground tabular-nums">
        Page {page} of {pages}
        {detail !== undefined && ` · ${detail}`}
      </span>
      <span className="text-right">
        {page < pages && (
          <Button asChild variant="outline">
            <Link rel="next" href={href(page + 1)}>
              {next}
              <ArrowRightIcon aria-hidden />
            </Link>
          </Button>
        )}
      </span>
    </nav>
  );
}
