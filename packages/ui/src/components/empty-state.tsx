import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@repo/ui/components/empty";
import { cn } from "@repo/ui/lib/utils";
import type { ReactNode } from "react";

/** Nothing to show yet, or nothing that could be loaded. */
export function EmptyState({
  icon,
  title,
  action,
  framed = false,
  children,
}: {
  icon: ReactNode;
  title: string;
  action?: ReactNode;
  /** Draws its own warm panel, for use directly on a page. */
  framed?: boolean;
  children?: ReactNode;
}) {
  return (
    <Empty
      className={cn(
        framed
          ? "rounded-xl border border-dashed border-border-strong bg-ivory/60"
          : "py-8 md:py-10",
      )}
    >
      <EmptyHeader>
        <EmptyMedia
          variant="icon"
          aria-hidden
          className={cn(!framed && "bg-muted text-link")}
        >
          {icon}
        </EmptyMedia>
        <EmptyTitle
          className={framed ? "font-serif text-xl font-medium" : "text-base"}
        >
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
