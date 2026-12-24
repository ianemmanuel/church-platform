import { EmptyState } from "@repo/ui/components/empty-state";
import type { ReactNode } from "react";

/** A whole page that is only a message: not found, something went wrong. */
export function MessageScreen({
  icon,
  title,
  action,
  children,
}: {
  icon: ReactNode;
  title: string;
  action: ReactNode;
  children: ReactNode;
}) {
  return (
    <main
      id="content"
      className="mx-auto flex min-h-[70vh] w-full max-w-xl flex-col justify-center px-4 py-10"
    >
      <h1 className="sr-only">{title}</h1>
      <div className="rounded-xl border bg-card shadow-resting">
        <EmptyState icon={icon} title={title} action={action}>
          {children}
        </EmptyState>
      </div>
    </main>
  );
}
