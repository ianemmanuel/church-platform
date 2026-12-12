"use client";

import { ANNOUNCEMENT_LIMITS } from "@repo/content";
import type { AdminAnnouncement } from "@repo/types";
import { useRouter } from "next/navigation";
import { useUnsavedWarning } from "@repo/ui/hooks/use-unsaved-warning";
import { useState, useSyncExternalStore, useTransition } from "react";
import {
  createAnnouncementAction,
  saveAnnouncementAction,
  transitionAnnouncementAction,
  type AnnouncementActionResult,
} from "@/app/(protected)/announcements/actions";
import {
  Badge,
  buttonClass,
  Card,
  inputClass,
  secondaryButtonClass,
} from "@/components/admin-ui";

/** ISO to the value of a datetime-local input, in the browser's time zone. */
function toLocal(iso: string | null): string {
  if (iso === null) return "";
  const date = new Date(iso);
  const shifted = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return shifted.toISOString().slice(0, 16);
}
const toIso = (local: string): string | null =>
  local === "" ? null : new Date(local).toISOString();

const subscribe = () => () => undefined;

function Editor({ initial }: { initial: AdminAnnouncement | null }) {
  const router = useRouter();
  const [item, setItem] = useState(initial);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [body, setBody] = useState(initial?.body ?? "");
  const [publishAt, setPublishAt] = useState(
    toLocal(initial?.publishAt ?? null),
  );
  const [expiresAt, setExpiresAt] = useState(
    toLocal(initial?.expiresAt ?? null),
  );
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState<{ error: boolean; text: string }>();
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [pending, startTransition] = useTransition();
  useUnsavedWarning(dirty);
  const readOnly = item !== null && !item.canEdit;

  const edit = (set: (value: string) => void) => (value: string) => {
    set(value);
    setDirty(true);
    setStatus(undefined);
  };

  function apply(result: AnnouncementActionResult, done: string) {
    if (!result.ok) {
      setStatus({ error: true, text: result.message });
      return;
    }
    setItem(result.data);
    setPublishAt(toLocal(result.data.publishAt));
    setDirty(false);
    setStatus({ error: false, text: done });
  }

  function save() {
    const input = {
      title,
      body,
      publishAt: toIso(publishAt),
      expiresAt: toIso(expiresAt),
    };
    startTransition(async () => {
      if (item === null) {
        const result = await createAnnouncementAction(input);
        if (result.ok) router.replace(`/announcements/${result.data.id}`);
        else setStatus({ error: true, text: result.message });
      } else {
        apply(
          await saveAnnouncementAction(item.id, item.version, input),
          "Saved.",
        );
      }
    });
  }

  const transition = (action: "publish" | "archive") => {
    if (item === null) return;
    startTransition(async () => {
      apply(
        await transitionAnnouncementAction(item.id, item.version, action),
        action === "publish" ? "Published." : "Archived.",
      );
      setConfirmArchive(false);
    });
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      {/* Nothing typed during a save could be kept, so nothing can be typed. */}
      <fieldset disabled={pending} className="space-y-6">
        {item !== null && (
          <Card title="Publication">
            <p className="flex items-center gap-2 text-sm">
              <Badge>{item.status.toLowerCase()}</Badge>
              {item.status === "PUBLISHED" &&
                (item.isLive ? "Visible to visitors now." : "Not visible now.")}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {item.actions.includes("publish") && (
                <button
                  type="button"
                  className={secondaryButtonClass}
                  disabled={pending || dirty}
                  onClick={() => transition("publish")}
                >
                  Publish
                </button>
              )}
              {item.actions.includes("archive") && (
                <button
                  type="button"
                  className={secondaryButtonClass}
                  disabled={pending || dirty}
                  onClick={() =>
                    confirmArchive
                      ? transition("archive")
                      : setConfirmArchive(true)
                  }
                >
                  {confirmArchive ? "Confirm: archive permanently" : "Archive…"}
                </button>
              )}
              {dirty && (
                <span className="text-xs text-muted-foreground">
                  Save your changes first.
                </span>
              )}
            </div>
          </Card>
        )}
        <Card title="Announcement">
          <label className="flex flex-col gap-1 text-sm font-medium">
            Title
            <input
              className={inputClass}
              value={title}
              required
              maxLength={ANNOUNCEMENT_LIMITS.title}
              disabled={readOnly}
              onChange={(e) => edit(setTitle)(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Text
            <textarea
              className={inputClass}
              rows={8}
              value={body}
              maxLength={ANNOUNCEMENT_LIMITS.body}
              disabled={readOnly}
              onChange={(e) => edit(setBody)(e.target.value)}
            />
            <span className="text-xs font-normal text-muted-foreground">
              The same simple formatting as sermons.
            </span>
          </label>
          <div className="flex flex-wrap gap-4">
            <label className="flex flex-col gap-1 text-sm font-medium">
              Show from (empty: when published)
              <input
                type="datetime-local"
                className={inputClass}
                value={publishAt}
                disabled={readOnly}
                onChange={(e) => edit(setPublishAt)(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              Hide after (optional)
              <input
                type="datetime-local"
                className={inputClass}
                value={expiresAt}
                disabled={readOnly}
                onChange={(e) => edit(setExpiresAt)(e.target.value)}
              />
            </label>
          </div>
        </Card>
        {status !== undefined && (
          <p
            role={status.error ? "alert" : "status"}
            className={
              status.error ? "text-sm text-destructive" : "text-sm font-medium"
            }
          >
            {status.text}
          </p>
        )}
        {!readOnly && (
          <button type="submit" className={buttonClass} disabled={pending}>
            {pending ? "Working…" : item === null ? "Create draft" : "Save"}
          </button>
        )}
      </fieldset>
    </form>
  );
}

/** Rendered in the browser only: the date fields use its time zone. */
export function AnnouncementEditor(props: {
  initial: AdminAnnouncement | null;
}) {
  const browser = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  return browser ? <Editor {...props} /> : <p role="status">Loading…</p>;
}
