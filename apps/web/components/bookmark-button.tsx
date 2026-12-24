"use client";

import { SignInButton } from "@clerk/nextjs";
import type { BookmarkStatus } from "@repo/types";
import { Button } from "@repo/ui/components/button";
import { BookmarkCheckIcon, BookmarkIcon } from "lucide-react";
import { ErrorText } from "@/components/member-state";
import { useMemberAction, useMemberResource } from "@/lib/member-api";

/**
 * "Save sermon" on the sermon page. The state is read in the browser, so
 * nothing about a member is ever part of the page's HTML.
 */
export function BookmarkButton({ slug }: { slug: string }) {
  const path = `/v1/public/bookmarks/${slug}` as const;
  const { resource, reload, setData } = useMemberResource<BookmarkStatus>(path);
  const { run, pending, error } = useMemberAction();

  if (resource.status === "signed-out") {
    return (
      <SignInButton>
        <Button type="button" variant="outline">
          <BookmarkIcon aria-hidden />
          Save sermon
        </Button>
      </SignInButton>
    );
  }

  const saved = resource.status === "ready" && resource.data.bookmarked;

  async function toggle() {
    const result = await run<BookmarkStatus>(saved ? "DELETE" : "PUT", path);
    if (result) setData(result.data);
  }

  return (
    <>
      {resource.status === "error" ? (
        <Button type="button" variant="outline" onClick={reload}>
          <BookmarkIcon aria-hidden />
          Check saved state again
        </Button>
      ) : (
        <Button
          type="button"
          variant="outline"
          aria-pressed={saved}
          disabled={resource.status === "loading" || pending}
          onClick={() => void toggle()}
        >
          {saved ? (
            <BookmarkCheckIcon aria-hidden className="text-gold" />
          ) : (
            <BookmarkIcon aria-hidden />
          )}
          {saved ? "Saved" : "Save sermon"}
        </Button>
      )}
      {(error !== null || resource.status === "error") && (
        <div className="order-last w-full">
          <ErrorText>
            {error ?? (resource.status === "error" ? resource.message : "")}
          </ErrorText>
        </div>
      )}
    </>
  );
}
