"use client";

import { SignInButton } from "@clerk/nextjs";
import type { ReactNode } from "react";
import type { Resource } from "@/lib/member-api";

export const buttonClass =
  "rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50";
export const secondaryButtonClass =
  "rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50";

export function ErrorText({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="text-sm text-destructive">
      {children}
    </p>
  );
}

/** The loading, signed-out and failure states every member view shares. */
export function MemberState<T>({
  resource,
  onRetry,
  signedOut = "Sign in to see this.",
  children,
}: {
  resource: Resource<T>;
  onRetry: () => void;
  signedOut?: string;
  children: (data: T) => ReactNode;
}) {
  switch (resource.status) {
    case "loading":
      return (
        <p role="status" className="text-sm text-muted-foreground">
          Loading…
        </p>
      );
    case "signed-out":
      return (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">{signedOut}</p>
          <SignInButton>
            <button type="button" className={secondaryButtonClass}>
              Sign in
            </button>
          </SignInButton>
        </div>
      );
    case "error":
      return (
        <div className="space-y-3">
          <ErrorText>{resource.message}</ErrorText>
          <button
            type="button"
            className={secondaryButtonClass}
            onClick={onRetry}
          >
            Try again
          </button>
        </div>
      );
    case "ready":
      return <>{children(resource.data)}</>;
  }
}
