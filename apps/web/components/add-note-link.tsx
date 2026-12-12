"use client";

import { useAuth } from "@clerk/nextjs";
import Link from "next/link";

/** Shown to signed-in members only, so the page itself stays cacheable. */
export function AddNoteLink({ sermon }: { sermon: string }) {
  const { isSignedIn } = useAuth();
  if (!isSignedIn) return null;
  return (
    <p className="flex flex-wrap items-center gap-4">
      <Link
        href={`/account/notes/new?sermon=${sermon}`}
        className="rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-accent"
      >
        Add a private note
      </Link>
      <Link
        href={`/account/notes?sermon=${sermon}`}
        className="text-sm underline underline-offset-4"
      >
        Your notes on this sermon
      </Link>
    </p>
  );
}
