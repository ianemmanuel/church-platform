"use client";

import { DISPLAY_NAME_LIMITS } from "@repo/content";
import type { MemberMeResponse } from "@repo/types";
import { Button } from "@repo/ui/components/button";
import { Input } from "@repo/ui/components/input";
import { useState } from "react";
import { ErrorText, MemberState } from "@/components/member-state";
import { useMemberAction, useMemberResource } from "@/lib/member-api";

function Form({
  me,
  listed,
  saved,
}: {
  me: MemberMeResponse;
  /** In the member directory: clearing the name takes them out of it. */
  listed: boolean;
  saved: (displayName: string | null) => void;
}) {
  const [name, setName] = useState(me.displayName ?? "");
  const [done, setDone] = useState(false);
  const { run, pending, error } = useMemberAction();
  const leaving = listed && name.trim() === "";

  async function save() {
    const displayName = name.trim() === "" ? null : name.trim();
    if (await run("PATCH", "/v1/public/me", { displayName })) {
      saved(displayName);
      setDone(true);
    }
  }

  return (
    <form
      className="space-y-4 rounded-xl border bg-card p-5 shadow-resting sm:p-6"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <label className="flex flex-col gap-2 text-sm font-medium">
        Name shown beside your comments
        <Input
          className="max-w-sm"
          autoComplete="nickname"
          value={name}
          maxLength={DISPLAY_NAME_LIMITS.max}
          placeholder={me.firstName ?? "Member"}
          onChange={(e) => {
            setName(e.target.value);
            setDone(false);
          }}
        />
      </label>
      <p className="text-sm text-muted-foreground">
        Leave it empty to use your first name.
      </p>
      {leaving && (
        <p role="alert" className="text-sm font-medium text-destructive">
          Saving an empty name also removes you from the member directory.
        </p>
      )}
      {error !== null && <ErrorText>{error}</ErrorText>}
      <Button type="submit" variant="outline" disabled={pending}>
        {leaving ? "Clear name and leave the directory" : "Save name"}
      </Button>
      {done && (
        <span role="status" className="ml-3 text-sm font-medium text-success">
          Saved.
        </span>
      )}
    </form>
  );
}

export function DisplayName({
  listed,
  onSaved,
}: {
  listed: boolean;
  onSaved: () => void;
}) {
  const { resource, reload, setData } =
    useMemberResource<MemberMeResponse>("/v1/public/me");
  return (
    <MemberState resource={resource} onRetry={reload}>
      {(me) => (
        <Form
          me={me}
          listed={listed}
          saved={(displayName) => {
            setData({ ...me, displayName });
            onSaved();
          }}
        />
      )}
    </MemberState>
  );
}
