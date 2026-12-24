"use client";

import type { BookmarkListResponse, BookmarkStatus } from "@repo/types";
import { Button } from "@repo/ui/components/button";
import { EmptyState } from "@repo/ui/components/empty-state";
import { Skeleton } from "@repo/ui/components/skeleton";
import { BookmarkIcon, BookmarkXIcon } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { ErrorText, MemberState } from "@/components/member-state";
import { SermonGrid } from "@/components/sermon-card";
import { useMemberAction, useMemberResource } from "@/lib/member-api";

export function SavedSermons() {
  const [page, setPage] = useState(1);
  const { resource, reload, refresh, setData } =
    useMemberResource<BookmarkListResponse>(
      `/v1/public/bookmarks?page=${page}`,
    );
  const { run, pending, error } = useMemberAction();
  const [removed, setRemoved] = useState("");
  // The removed card takes its button with it: focus moves to the count.
  const count = useRef<HTMLParagraphElement>(null);

  async function remove(
    list: BookmarkListResponse,
    slug: string,
    title: string,
  ) {
    const result = await run<BookmarkStatus>(
      "DELETE",
      `/v1/public/bookmarks/${slug}`,
    );
    if (!result) return;
    setRemoved(`Removed “${title}” from your saved sermons.`);
    const items = list.items.filter((item) => item.slug !== slug);
    setData({ ...list, items, total: list.total - 1 });
    // Fill the gap from the next page, or step back from an emptied one.
    if (items.length === 0 && page > 1) setPage(page - 1);
    else refresh();
    count.current?.focus();
  }

  return (
    <div className="space-y-6">
      {error !== null && <ErrorText>{error}</ErrorText>}
      <p role="status" className="sr-only">
        {removed}
      </p>
      <MemberState
        resource={resource}
        onRetry={reload}
        skeleton={
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-64 rounded-xl" />
            ))}
          </div>
        }
      >
        {(list) => {
          const pages = Math.max(1, Math.ceil(list.total / list.pageSize));
          return (
            <div className="space-y-6">
              <p
                ref={count}
                tabIndex={-1}
                className="text-sm text-muted-foreground outline-none"
              >
                {list.total === 0
                  ? "You have no saved sermons."
                  : `${list.total} saved ${list.total === 1 ? "sermon" : "sermons"}`}
              </p>
              {list.total === 0 ? (
                <EmptyState
                  framed
                  icon={<BookmarkIcon />}
                  title="Nothing saved yet"
                >
                  Choose “Save sermon” on any sermon to keep it here.{" "}
                  <Link href="/sermons" className="underline">
                    Browse sermons
                  </Link>
                </EmptyState>
              ) : (
                <SermonGrid
                  sermons={list.items}
                  action={(sermon) => (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={pending}
                      aria-label={`Remove ${sermon.title} from saved sermons`}
                      onClick={() =>
                        void remove(list, sermon.slug, sermon.title)
                      }
                    >
                      <BookmarkXIcon aria-hidden />
                      Remove
                    </Button>
                  )}
                />
              )}
              {pages > 1 && (
                <nav aria-label="Pagination" className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={page <= 1}
                    onClick={() => setPage(page - 1)}
                  >
                    Previous
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={page >= pages}
                    onClick={() => setPage(page + 1)}
                  >
                    Next
                  </Button>
                </nav>
              )}
            </div>
          );
        }}
      </MemberState>
    </div>
  );
}
