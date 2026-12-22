"use client";

import { SignInButton } from "@clerk/nextjs";
import { Button } from "@repo/ui/components/button";
import { Skeleton } from "@repo/ui/components/skeleton";
import { CircleAlertIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { Resource } from "@/lib/member-api";

export function ErrorText({ children }: { children: ReactNode }) {
  return (
    <p
      role="alert"
      className="flex items-start gap-2 rounded-lg bg-destructive-soft px-3.5 py-2.5 text-sm font-medium text-destructive"
    >
      <CircleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

/** The loading, signed-out and failure states every member view shares. */
export function MemberState<T>({
  resource,
  onRetry,
  signedOut = "Sign in to see this.",
  skeleton = <Skeleton className="h-20 rounded-xl" />,
  children,
}: {
  resource: Resource<T>;
  onRetry: () => void;
  signedOut?: string;
  /** Drawn while loading, in the shape of what is coming. */
  skeleton?: ReactNode;
  children: (data: T) => ReactNode;
}) {
  switch (resource.status) {
    case "loading":
      return (
        <div>
          <span role="status" className="sr-only">
            Loading…
          </span>
          {skeleton}
        </div>
      );
    case "signed-out":
      return (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border bg-card px-5 py-4">
          <p className="text-sm font-medium">{signedOut}</p>
          <SignInButton>
            <Button type="button">Sign in</Button>
          </SignInButton>
        </div>
      );
    case "error":
      return (
        <div className="space-y-3">
          <ErrorText>{resource.message}</ErrorText>
          <Button type="button" variant="outline" onClick={onRetry}>
            Try again
          </Button>
        </div>
      );
    case "ready":
      return <>{children(resource.data)}</>;
  }
}
