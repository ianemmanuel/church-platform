"use client";

import { buttonClass } from "@/components/admin-ui";

export default function ContentError({ reset }: { reset: () => void }) {
  return (
    <main className="mx-auto w-full max-w-xl space-y-4 p-6 text-center">
      <h1 className="text-xl font-semibold">Something went wrong</h1>
      <p className="text-sm text-muted-foreground">
        This page could not be loaded. Nothing was changed.
      </p>
      <button type="button" className={buttonClass} onClick={reset}>
        Try again
      </button>
    </main>
  );
}
