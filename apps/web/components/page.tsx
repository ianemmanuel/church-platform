/** The pieces every public page is built from. */
import { cn } from "@repo/ui/lib/utils";
import type { ReactNode } from "react";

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
