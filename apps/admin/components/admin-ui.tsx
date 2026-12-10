import type { PermissionDefinition, PermissionKey } from "@repo/types";
import type { ReactNode } from "react";
import { feedbackFor } from "@/lib/feedback";

export function Page({
  title,
  intro,
  children,
}: {
  title: string;
  intro?: string;
  children: ReactNode;
}) {
  return (
    <main className="mx-auto w-full max-w-4xl space-y-6 p-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {intro !== undefined && (
          <p className="text-sm text-muted-foreground">{intro}</p>
        )}
      </div>
      {children}
    </main>
  );
}

export function Card({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="space-y-4 rounded-xl border bg-card p-6 shadow-sm">
      <h2 className="text-base font-semibold">{title}</h2>
      {children}
    </section>
  );
}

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
  return (
    <p
      role="status"
      className={
        feedback.kind === "error"
          ? "rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
          : "rounded-md border bg-muted p-3 text-sm"
      }
    >
      {feedback.text}
    </p>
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
  return (
    <Card title={status === 403 ? "Not authorized" : "Unavailable"}>
      <p className="text-sm text-muted-foreground">
        {status === 403
          ? "Your account does not have the permission this section requires. Access is decided by the API from your role and assigned permissions."
          : `The API could not provide this section (${code}).`}
      </p>
    </Card>
  );
}

export function Badge({
  children,
  tone = "default",
}: {
  children: ReactNode;
  tone?: "default" | "warning";
}) {
  return (
    <span
      className={
        tone === "warning"
          ? "rounded-full bg-destructive/10 px-2 py-0.5 text-xs font-medium text-destructive"
          : "rounded-full bg-muted px-2 py-0.5 text-xs font-medium"
      }
    >
      {children}
    </span>
  );
}

export const buttonClass =
  "rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:opacity-90";
export const secondaryButtonClass =
  "rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-muted";
export const inputClass = "rounded-md border bg-background px-3 py-1.5 text-sm";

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
    <fieldset className="space-y-3">
      {pools.map((pool) => (
        <div key={pool} className="space-y-2">
          <legend className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {pool.toLowerCase()} pool
          </legend>
          {catalogue
            .filter((p) => p.pool === pool)
            .map((p) => (
              <label key={p.key} className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  name="permissions"
                  value={p.key}
                  defaultChecked={held.has(p.key)}
                  className="mt-1"
                />
                <span>
                  <code className="font-medium">{p.key}</code>
                  <span className="block text-muted-foreground">
                    {p.description}
                  </span>
                </span>
              </label>
            ))}
        </div>
      ))}
    </fieldset>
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
          <Badge>{p}</Badge>
        </li>
      ))}
    </ul>
  );
}
