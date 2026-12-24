"use client";

import type { DirectoryEntry } from "@repo/types";
import { EmptyState } from "@repo/ui/components/empty-state";
import { Skeleton } from "@repo/ui/components/skeleton";
import { UsersIcon } from "lucide-react";
import { MemberState } from "@/components/member-state";
import { useMemberResource } from "@/lib/member-api";

export function DirectoryEntryView({ id }: { id: string }) {
  const { resource, reload } = useMemberResource<DirectoryEntry>(
    `/v1/public/directory/${id}`,
  );

  // Removed, hidden and never there look the same.
  if (resource.status === "error" && resource.code === "NOT_FOUND") {
    return (
      <EmptyState framed icon={<UsersIcon />} title="Not in the directory">
        There is no listing at this address.
      </EmptyState>
    );
  }
  return (
    <MemberState
      resource={resource}
      onRetry={reload}
      skeleton={<Skeleton className="h-12 w-2/3" />}
    >
      {(person) => (
        <h1 className="font-serif text-3xl font-medium tracking-tight break-words sm:text-4xl">
          {person.displayName}
        </h1>
      )}
    </MemberState>
  );
}
