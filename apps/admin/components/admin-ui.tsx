import type { PermissionDefinition, PermissionKey } from "@repo/types";
import { Alert, AlertDescription } from "@repo/ui/components/alert";
import { Badge } from "@repo/ui/components/badge";
import { Button } from "@repo/ui/components/button";
import { Checkbox } from "@repo/ui/components/checkbox";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@repo/ui/components/empty";
import { cn } from "@repo/ui/lib/utils";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CircleAlertIcon,
  LockIcon,
} from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { ResultToast } from "@/components/result-toast";
import { feedbackFor } from "@/lib/feedback";

export const linkClass =
  "text-link underline decoration-link/40 underline-offset-4 hover:decoration-link";

export function Page({
  title,
  intro,
  back,
  badge,
  action,
  children,
}: {
  title: string;
  intro?: ReactNode;
  back?: { href: string; label: string };
  badge?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <main
      id="content"
      className="mx-auto w-full max-w-[88rem] space-y-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-8"
    >
      <div className="space-y-2">
        {back !== undefined && (
          <Link
            href={back.href}
            className="-ml-1 inline-flex min-h-11 items-center gap-1.5 rounded-md px-1 text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 md:min-h-8"
          >
            <ArrowLeftIcon aria-hidden className="size-4" />
            {back.label}
          </Link>
        )}
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
          <div className="max-w-3xl min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl leading-tight font-semibold tracking-tight text-balance break-words sm:text-[1.75rem]">
                {title}
              </h1>
              {badge}
            </div>
            {intro !== undefined && (
              <p className="text-sm leading-relaxed text-pretty text-muted-foreground sm:text-[0.9375rem]">
                {intro}
              </p>
            )}
          </div>
          {action}
        </div>
      </div>
      {children}
    </main>
  );
}

export function Card({
  title,
  action,
  id,
  className,
  children,
}: {
  title: string;
  action?: ReactNode;
  id?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      className={cn(
        "flex min-w-0 scroll-mt-20 flex-col gap-4 rounded-xl border bg-card p-5 shadow-resting sm:p-6",
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold tracking-tight">{title}</h2>
        {action}
      </div>
      {children}
    </section>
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
      prefetch={false}
      className="mt-auto inline-flex min-h-11 items-center gap-1.5 self-start rounded-md text-sm font-medium text-link outline-none hover:underline hover:underline-offset-4 focus-visible:ring-[3px] focus-visible:ring-ring/50 md:min-h-8"
    >
      {children}
      <ArrowRightIcon aria-hidden className="size-4" />
    </Link>
  );
}

export function EmptyState({
  icon,
  title,
  action,
  children,
}: {
  icon: ReactNode;
  title: string;
  action?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <Empty className="py-10">
      <EmptyHeader>
        <EmptyMedia variant="icon" aria-hidden className="bg-muted text-link">
          {icon}
        </EmptyMedia>
        <EmptyTitle className="text-base">{title}</EmptyTitle>
        {children !== undefined && (
          <EmptyDescription>{children}</EmptyDescription>
        )}
      </EmptyHeader>
      {action !== undefined && <EmptyContent>{action}</EmptyContent>}
    </Empty>
  );
}

export function Notice({
  tone = "info",
  children,
}: {
  tone?: "info" | "success" | "warning" | "destructive";
  children: ReactNode;
}) {
  return (
    <Alert variant={tone} role={tone === "destructive" ? "alert" : "note"}>
      <CircleAlertIcon aria-hidden />
      <AlertDescription>
        <div>{children}</div>
      </AlertDescription>
    </Alert>
  );
}

/** The result a Server Action left in the address: a toast, or a lasting error. */
export function Feedback({
  searchParams,
}: {
  searchParams: Record<string, string | string[] | undefined>;
}) {
  const feedback = feedbackFor({
    notice: searchParams["notice"],
    error: searchParams["error"],
  });
  if (feedback === null) return null;
  return feedback.kind === "error" ? (
    <Notice tone="destructive">{feedback.text}</Notice>
  ) : (
    <ResultToast text={feedback.text} />
  );
}

/** Shown when the API refused to load a section. */
export function Unavailable({
  status,
  code,
}: {
  status: number;
  code: string;
}) {
  const refused = status === 403;
  return (
    <section className="rounded-xl border bg-card shadow-resting">
      <EmptyState
        icon={refused ? <LockIcon /> : <CircleAlertIcon />}
        title={
          refused
            ? "You do not have access to this"
            : "This could not be loaded"
        }
        action={
          <Button asChild variant="outline">
            <Link href="/">Back to the overview</Link>
          </Button>
        }
      >
        {refused
          ? "Your role does not include the permission this section needs. The platform administrator or the Pastor can change that."
          : code === "RATE_LIMITED"
            ? "Too many requests in a short time. Wait a minute, then reload the page."
            : `Please try again in a moment (${code}).`}
      </EmptyState>
    </section>
  );
}

export function Pager({
  page,
  pages,
  href,
  label = "Pagination",
  detail,
}: {
  page: number;
  pages: number;
  href: (page: number) => string;
  label?: string;
  detail?: string;
}) {
  if (pages <= 1) return null;
  return (
    <nav
      aria-label={label}
      className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 border-t pt-4 text-sm"
    >
      <span>
        {page > 1 && (
          <Button asChild variant="outline" size="sm">
            <Link href={href(page - 1)}>Previous</Link>
          </Button>
        )}
      </span>
      <span className="text-muted-foreground tabular-nums">
        Page {page} of {pages}
        {detail !== undefined && ` · ${detail}`}
      </span>
      <span className="text-right">
        {page < pages && (
          <Button asChild variant="outline" size="sm">
            <Link href={href(page + 1)}>Next</Link>
          </Button>
        )}
      </span>
    </nav>
  );
}

/** Links that look like tabs: each view has its own address. */
export function ViewTabs({
  label,
  items,
}: {
  label: string;
  items: { href: string; label: string; current: boolean; count?: number }[];
}) {
  return (
    <nav aria-label={label} className="-mx-1 overflow-x-auto px-1">
      <ul className="flex min-w-max gap-5 border-b">
        {items.map((item) => (
          <li key={item.href}>
            <Link
              href={item.href}
              prefetch={false}
              aria-current={item.current ? "page" : undefined}
              className="-mb-px flex min-h-11 items-center gap-1.5 border-b-2 border-transparent text-sm font-medium text-muted-foreground transition-colors duration-(--duration-fast) outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-[current=page]:border-link aria-[current=page]:text-foreground"
            >
              {item.label}
              {item.count !== undefined && (
                <span className="text-muted-foreground tabular-nums">
                  ({item.count})
                </span>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/**
 * Checkboxes for the permissions a grant may hold. Offering only the
 * assignable pools is a convenience; the API validates every submission.
 */
export function PermissionChecklist({
  catalogue,
  pools,
  assigned,
}: {
  catalogue: readonly PermissionDefinition[];
  pools: readonly PermissionDefinition["pool"][];
  assigned: readonly PermissionKey[];
}) {
  const held = new Set(assigned);
  return (
    <div className="space-y-6">
      {pools.map((pool) => (
        <fieldset key={pool}>
          <legend className="mb-2 text-sm font-medium">
            {pool === "PASTOR" ? "Leading the church site" : "Writing sermons"}
          </legend>
          <div className="grid gap-x-6 sm:grid-cols-2">
            {catalogue
              .filter((p) => p.pool === pool)
              .map((p) => (
                <label
                  key={p.key}
                  className="-mx-2 flex min-h-11 cursor-pointer items-start gap-3 rounded-md px-2 py-2.5 text-sm hover:bg-muted"
                >
                  <Checkbox
                    name="permissions"
                    value={p.key}
                    defaultChecked={held.has(p.key)}
                    className="mt-0.5"
                  />
                  <span>
                    <span className="block leading-snug font-medium">
                      {p.description}
                    </span>
                    <code className="text-xs text-muted-foreground">
                      {p.key}
                    </code>
                  </span>
                </label>
              ))}
          </div>
        </fieldset>
      ))}
    </div>
  );
}

export function PermissionList({
  permissions,
}: {
  permissions: readonly PermissionKey[];
}) {
  if (permissions.length === 0)
    return <p className="text-sm text-muted-foreground">None assigned.</p>;
  return (
    <ul className="flex flex-wrap gap-1.5">
      {permissions.map((p) => (
        <li key={p}>
          <Badge variant="muted">{p}</Badge>
        </li>
      ))}
    </ul>
  );
}
