"use client";

import { ANNOUNCEMENT_LIMITS } from "@repo/content";
import type { AdminAnnouncement } from "@repo/types";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@repo/ui/components/alert-dialog";
import { Button } from "@repo/ui/components/button";
import { Input } from "@repo/ui/components/input";
import { Skeleton } from "@repo/ui/components/skeleton";
import { toast } from "@repo/ui/components/sonner";
import { Spinner } from "@repo/ui/components/spinner";
import { Textarea } from "@repo/ui/components/textarea";
import { ArchiveIcon, GlobeIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useUnsavedWarning } from "@repo/ui/hooks/use-unsaved-warning";
import { useState, useSyncExternalStore, useTransition } from "react";
import {
  createAnnouncementAction,
  saveAnnouncementAction,
  transitionAnnouncementAction,
  type AnnouncementActionResult,
} from "@/app/(protected)/announcements/actions";
import { Card, Notice } from "@/components/admin-ui";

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
    toast.success(done);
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
      <fieldset disabled={pending} className="max-w-4xl space-y-5">
        {item !== null && (
          <Card title="Publication">
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              {item.status === "PUBLISHED"
                ? item.isLive
                  ? "Visitors can see this now."
                  : "Published, but outside its dates: visitors cannot see it now."
                : item.status === "ARCHIVED"
                  ? "Archived. It cannot be changed."
                  : "Only administrators can see this."}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {item.actions.includes("publish") && (
                <Button
                  type="button"
                  disabled={pending || dirty}
                  onClick={() => transition("publish")}
                >
                  <GlobeIcon aria-hidden />
                  Publish
                </Button>
              )}
              {item.actions.includes("archive") && (
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={pending || dirty}
                    >
                      <ArchiveIcon aria-hidden />
                      Archive
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>
                        Archive this announcement?
                      </AlertDialogTitle>
                      <AlertDialogDescription>
                        It leaves the public site and cannot be changed or
                        published again.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction
                        variant="destructive"
                        onClick={() => transition("archive")}
                      >
                        Archive for good
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              )}
              {dirty && (
                <span className="text-sm text-muted-foreground">
                  Save your changes first.
                </span>
              )}
            </div>
          </Card>
        )}
        <Card title="Announcement">
          <label className="flex flex-col gap-2 text-sm font-medium">
            Title
            <Input
              value={title}
              required
              maxLength={ANNOUNCEMENT_LIMITS.title}
              disabled={readOnly}
              onChange={(e) => edit(setTitle)(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-2 text-sm font-medium">
            Text
            <Textarea
              rows={10}
              value={body}
              maxLength={ANNOUNCEMENT_LIMITS.body}
              disabled={readOnly}
              onChange={(e) => edit(setBody)(e.target.value)}
            />
            <span className="text-sm font-normal text-muted-foreground">
              For an event, write its date, time and place here: the site shows
              only the day this was posted. The same simple formatting as
              sermons.
            </span>
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-2 text-sm font-medium">
              Show from (empty: when published)
              <Input
                type="datetime-local"
                value={publishAt}
                disabled={readOnly}
                onChange={(e) => edit(setPublishAt)(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-2 text-sm font-medium">
              Hide after (optional)
              <Input
                type="datetime-local"
                value={expiresAt}
                disabled={readOnly}
                onChange={(e) => edit(setExpiresAt)(e.target.value)}
              />
            </label>
          </div>
        </Card>
        {status?.error === true && (
          <Notice tone="destructive">{status.text}</Notice>
        )}
        {!readOnly && (
          <div className="sticky bottom-0 z-20 -mx-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t bg-card/95 px-4 py-3 backdrop-blur-md sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
            <Button type="submit" disabled={pending}>
              {pending && <Spinner aria-hidden />}
              {pending ? "Working…" : item === null ? "Create draft" : "Save"}
            </Button>
            <span role="status" className="text-sm text-muted-foreground">
              {dirty ? "Unsaved changes" : (status?.text ?? "")}
            </span>
          </div>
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
  return browser ? (
    <Editor {...props} />
  ) : (
    <div>
      <span role="status" className="sr-only">
        Loading…
      </span>
      <Skeleton className="h-96 rounded-xl" />
    </div>
  );
}
