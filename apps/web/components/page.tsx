/** The pieces every public page is built from. */
import { Button } from "@repo/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@repo/ui/components/empty";
import { cn } from "@repo/ui/lib/utils";
import { ArrowLeftIcon, ArrowRightIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

export const linkClass =
  "text-link underline decoration-link/40 underline-offset-4 transition-colors hover:decoration-link";

const WIDTHS = {
  wide: "max-w-6xl",
  reading: "max-w-3xl",
} as const;

export function PageMain({
  width = "reading",
  className,
  children,
  ...props
}: {
  width?: keyof typeof WIDTHS;
  className?: string;
  children: ReactNode;
  "aria-busy"?: boolean;
}) {
  return (
    <main
      id="content"
      className={cn(
        "mx-auto w-full px-5 py-10 sm:px-8 sm:py-14",
        WIDTHS[width],
        className,
      )}
      {...props}
    >
      {children}
    </main>
  );
}

export function PageTitle({
  title,
  intro,
  action,
}: {
  title: string;
  intro?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
      <div className="max-w-2xl space-y-3">
        <h1 className="font-serif text-4xl leading-[1.1] font-medium tracking-tight text-balance sm:text-5xl">
          {title}
        </h1>
        {intro !== undefined && (
          <p className="text-base leading-relaxed text-pretty text-muted-foreground sm:text-lg">
            {intro}
          </p>
        )}
      </div>
      {action}
    </header>
  );
}

export function BackLink({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      className="group/back -ml-1 inline-flex min-h-11 items-center gap-2 rounded-md px-1 text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <ArrowLeftIcon
        aria-hidden
        className="size-4 transition-transform duration-(--duration-base) ease-calm group-hover/back:-translate-x-0.5"
      />
      {children}
    </Link>
  );
}

export function MoreLink({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      className="group/more inline-flex min-h-11 items-center gap-2 rounded-md text-sm font-medium text-link outline-none hover:underline hover:underline-offset-4 focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      {children}
      <ArrowRightIcon
        aria-hidden
        className="size-4 transition-transform duration-(--duration-base) ease-calm group-hover/more:translate-x-0.5"
      />
    </Link>
  );
}

export function EmptyState({
  icon,
  title,
  children,
  action,
}: {
  icon: ReactNode;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <Empty className="border border-dashed border-border-strong bg-ivory/60">
      <EmptyHeader>
        <EmptyMedia variant="icon" aria-hidden>
          {icon}
        </EmptyMedia>
        <EmptyTitle className="font-serif text-xl font-medium">
          {title}
        </EmptyTitle>
        {children !== undefined && (
          <EmptyDescription>{children}</EmptyDescription>
        )}
      </EmptyHeader>
      {action !== undefined && <EmptyContent>{action}</EmptyContent>}
    </Empty>
  );
}

/** Links to the pages before and after this one. */
export function Pager({
  page,
  pages,
  href,
  previous = "Previous",
  next = "Next",
}: {
  page: number;
  pages: number;
  href: (page: number) => string;
  previous?: string;
  next?: string;
}) {
  if (pages <= 1 || page > pages) return null;
  return (
    <nav
      aria-label="Pagination"
      className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 border-t pt-6"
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
      <span className="text-sm text-muted-foreground tabular-nums">
        Page {page} of {pages}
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

/** A full-page message: not found, unavailable. */
export function MessagePage({
  icon,
  title,
  children,
  action,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
  action: ReactNode;
}) {
  return (
    <PageMain className="flex min-h-[60vh] flex-col items-center justify-center text-center">
      <span
        aria-hidden
        className="mb-6 flex size-14 items-center justify-center rounded-full bg-ivory-deep text-gold-strong [&_svg]:size-6"
      >
        {icon}
      </span>
      <h1 className="font-serif text-3xl font-medium tracking-tight text-balance sm:text-4xl">
        {title}
      </h1>
      <p className="mt-3 max-w-md leading-relaxed text-muted-foreground">
        {children}
      </p>
      <div className="mt-7">{action}</div>
    </PageMain>
  );
}
