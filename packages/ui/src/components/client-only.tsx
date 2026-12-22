"use client";

import { useSyncExternalStore, type ReactNode } from "react";

const never = () => () => undefined;

/**
 * Shows its children once the page is interactive. For third-party widgets
 * that render nothing on the server but may already be loaded when React
 * hydrates (Clerk's account button), which React reports as a mismatch.
 */
export function ClientOnly({
  children,
  fallback = null,
}: {
  children: ReactNode;
  /** Same size as the children, so nothing moves. */
  fallback?: ReactNode;
}) {
  const ready = useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
  return ready ? children : fallback;
}
