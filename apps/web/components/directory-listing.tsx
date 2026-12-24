"use client";

import type { DirectoryStatus } from "@repo/types";
import { Button } from "@repo/ui/components/button";
import { useState } from "react";
import { ErrorText, MemberState } from "@/components/member-state";
import { useMemberAction, type Resource } from "@/lib/member-api";

const PATH = "/v1/public/directory/me";

/** "List me" / "Remove me". Listing is off until the member turns it on. */
export function DirectoryListingControl({
  resource,
  onRetry,
  onChange,
}: {
  resource: Resource<DirectoryStatus>;
  onRetry: () => void;
  onChange: (status: DirectoryStatus) => void;
}) {
  const { run, pending, error } = useMemberAction();
  const [confirming, setConfirming] = useState(false);

  async function change(method: "PUT" | "DELETE") {
    const result = await run<DirectoryStatus>(method, PATH);
    if (result) {
      setConfirming(false);
      onChange(result.data);
    }
  }

  return (
    <MemberState resource={resource} onRetry={onRetry}>
      {({ listed, displayName }) => (
        <div className="space-y-4 rounded-xl border bg-card p-5 shadow-resting sm:p-6">
          <p role="status" className="font-medium">
            {listed
              ? `You are listed as “${displayName ?? "Member"}”.`
              : "You are not listed."}
          </p>
          <div className="space-y-2 text-sm leading-relaxed text-muted-foreground">
            <p>
              Listing is optional. If you list yourself, your display name is
              shown to anyone signed in to this site, and anyone can create an
              account. They may recognise it from your public comments. Nothing
              else about you is shown.
            </p>
            <p>You can remove yourself at any time.</p>
          </div>
          {error !== null && <ErrorText>{error}</ErrorText>}
          {!listed && displayName === null && (
            <p className="text-sm font-medium">
              Choose and save a display name first.
            </p>
          )}
          {!listed ? (
            <Button
              type="button"
              disabled={pending || displayName === null}
              onClick={() => void change("PUT")}
            >
              List me
            </Button>
          ) : confirming ? (
            <div className="space-y-3">
              <p className="text-sm font-medium">
                Remove your name from the directory?
              </p>
              <div className="flex flex-wrap gap-3">
                <Button
                  type="button"
                  variant="destructive"
                  disabled={pending}
                  onClick={() => void change("DELETE")}
                >
                  Yes, remove me
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setConfirming(false)}
                >
                  Stay listed
                </Button>
              </div>
            </div>
          ) : (
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirming(true)}
            >
              Remove me
            </Button>
          )}
        </div>
      )}
    </MemberState>
  );
}
