"use client";

import { DISPLAY_NAME_LIMITS } from "@repo/content";
import type { MemberMeResponse } from "@repo/types";
import { useState } from "react";
import {
  ErrorText,
  MemberState,
  secondaryButtonClass,
} from "@/components/member-state";
import { useMemberAction, useMemberResource } from "@/lib/member-api";

function Form({
  me,
  saved,
}: {
  me: MemberMeResponse;
  saved: (displayName: string | null) => void;
}) {
  const [name, setName] = useState(me.displayName ?? "");
  const [done, setDone] = useState(false);
  const { run, pending, error } = useMemberAction();

  async function save() {
    const displayName = name.trim() === "" ? null : name.trim();
    if (await run("PATCH", "/v1/public/me", { displayName })) {
      saved(displayName);
      setDone(true);
    }
  }

  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <label className="block text-sm font-medium">
        Name shown beside your comments
        <input
          className="mt-1 block w-full max-w-xs rounded-md border bg-background px-3 py-2 text-base"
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
      {error !== null && <ErrorText>{error}</ErrorText>}
      <button type="submit" className={secondaryButtonClass} disabled={pending}>
        Save name
      </button>
      {done && (
        <span role="status" className="ml-3 text-sm">
          Saved.
        </span>
      )}
    </form>
  );
}

export function DisplayName() {
  const { resource, reload, setData } =
    useMemberResource<MemberMeResponse>("/v1/public/me");
  return (
    <MemberState resource={resource} onRetry={reload}>
      {(me) => (
        <Form
          me={me}
          saved={(displayName) => setData({ ...me, displayName })}
        />
      )}
    </MemberState>
  );
}
