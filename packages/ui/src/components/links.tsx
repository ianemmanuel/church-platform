import { cn } from "@repo/ui/lib/utils";
import { ArrowLeftIcon, ArrowRightIcon } from "lucide-react";
import Link from "next/link";
import type { ComponentProps } from "react";

/** A link inside a sentence. */
export const linkClass =
  "text-link underline decoration-link/40 underline-offset-4 transition-colors hover:decoration-link";

const standalone =
  "inline-flex min-h-11 items-center gap-2 rounded-md text-sm font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-ring md:min-h-9";

type LinkProps = ComponentProps<typeof Link>;

/** "View all sermons →": leads from a section to its full page. */
export function MoreLink({ className, children, ...props }: LinkProps) {
  return (
    <Link
      className={cn(
        standalone,
        "group/more text-link hover:underline hover:underline-offset-4",
        className,
      )}
      {...props}
    >
      {children}
      <ArrowRightIcon
        aria-hidden
        className="size-4 transition-transform duration-(--duration-base) ease-calm group-hover/more:translate-x-0.5"
      />
    </Link>
  );
}

/** "← All sermons": leads up to the page this one belongs to. */
export function BackLink({ className, children, ...props }: LinkProps) {
  return (
    <Link
      className={cn(
        standalone,
        "group/back -ml-1 px-1 text-muted-foreground hover:text-foreground",
        className,
      )}
      {...props}
    >
      <ArrowLeftIcon
        aria-hidden
        className="size-4 transition-transform duration-(--duration-base) ease-calm group-hover/back:-translate-x-0.5"
      />
      {children}
    </Link>
  );
}
