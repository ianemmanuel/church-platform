"use client";

import { useAuth } from "@clerk/nextjs";
import { Button } from "@repo/ui/components/button";
import { NotebookPenIcon } from "lucide-react";
import Link from "next/link";

/** Shown to signed-in members only, so the page itself stays cacheable. */
export function AddNoteLink({ sermon }: { sermon: string }) {
  const { isSignedIn } = useAuth();
  if (!isSignedIn) return null;
  return (
    <>
      <Button asChild variant="outline">
        <Link href={`/account/notes/new?sermon=${sermon}`}>
          <NotebookPenIcon aria-hidden />
          Add a private note
        </Link>
      </Button>
      <Button asChild variant="link" className="px-1 text-link">
        <Link href={`/account/notes?sermon=${sermon}`}>
          Your notes on this sermon
        </Link>
      </Button>
    </>
  );
}
