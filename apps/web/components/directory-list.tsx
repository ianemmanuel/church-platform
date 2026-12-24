"use client";

import type { DirectoryListResponse } from "@repo/types";
import { Button } from "@repo/ui/components/button";
import { EmptyState } from "@repo/ui/components/empty-state";
import { Input } from "@repo/ui/components/input";
import { Skeleton } from "@repo/ui/components/skeleton";
import { UsersIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { MemberState } from "@/components/member-state";
import { useMemberResource } from "@/lib/member-api";

/** Search words stay in memory, never in the address bar. */
export function DirectoryList() {
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const query = new URLSearchParams({ page: String(page) });
  if (q) query.set("q", q);
  const { resource, reload } = useMemberResource<DirectoryListResponse>(
    `/v1/public/directory?${query.toString()}`,
  );

  return (
    <div className="space-y-6">
      <form
        role="search"
        aria-label="Search the member directory"
        className="flex flex-wrap items-end gap-3 rounded-xl border bg-ivory p-4 sm:p-5"
        onSubmit={(e) => {
          e.preventDefault();
          const entry = new FormData(e.currentTarget).get("q");
          setQ(typeof entry === "string" ? entry.trim() : "");
          setPage(1);
        }}
      >
        <label className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm font-medium">
          Name
          <Input name="q" type="search" maxLength={50} autoComplete="off" />
        </label>
        <Button type="submit" variant="outline">
          Search
        </Button>
      </form>

      <MemberState
        resource={resource}
        onRetry={reload}
        skeleton={
          <div className="space-y-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-14 rounded-xl" />
            ))}
          </div>
        }
      >
        {(list) => {
          const pages = Math.max(1, Math.ceil(list.total / list.pageSize));
          return (
            <div className="space-y-4">
              <p aria-live="polite" className="text-sm text-muted-foreground">
                {list.total} {list.total === 1 ? "person" : "people"}
                {q ? ` matching “${q}”` : " listed"}
              </p>
              {list.total === 0 ? (
                <EmptyState
                  framed
                  icon={<UsersIcon />}
                  title={q ? "No one matches" : "No one is listed yet"}
                >
                  {q
                    ? "Try part of a name, or clear the search."
                    : "Names appear here when people choose to list themselves."}
                </EmptyState>
              ) : (
                <ul className="divide-y overflow-hidden rounded-xl border bg-card shadow-resting">
                  {list.items.map((person) => (
                    <li key={person.id}>
                      <Link
                        href={`/account/directory/${person.id}`}
                        className="flex min-h-14 items-center px-5 font-medium break-words outline-none hover:bg-ivory focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-inset"
                      >
                        {person.displayName}
                      </Link>
                    </li>
                  ))}
                </ul>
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
