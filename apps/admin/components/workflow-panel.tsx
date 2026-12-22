"use client";

import type { MessageAction, MessageDetail } from "@repo/types";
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
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@repo/ui/components/dialog";
import { Textarea } from "@repo/ui/components/textarea";
import {
  ArchiveIcon,
  CircleCheckIcon,
  EyeOffIcon,
  GlobeIcon,
  MessageSquareTextIcon,
  RotateCcwIcon,
  SendIcon,
  Undo2Icon,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";
import { Card, Notice } from "@/components/admin-ui";
import { ACTION_LABELS } from "@/lib/content-messages";
import { formatTime } from "@/lib/format";

const ICONS: Record<MessageAction, LucideIcon> = {
  submit: SendIcon,
  withdraw: Undo2Icon,
  requestChanges: MessageSquareTextIcon,
  approve: CircleCheckIcon,
  publish: GlobeIcon,
  unpublish: EyeOffIcon,
  archive: ArchiveIcon,
  restore: RotateCcwIcon,
};

/** The usual next step first; the rest stay quiet. */
const PRIMARY: readonly MessageAction[] = ["submit", "approve", "publish"];

const QUESTIONS: Partial<
  Record<MessageAction, { title: string; text: string }>
> = {
  approve: {
    title: "Approve this sermon?",
    text: "It can then be published. It is not public yet.",
  },
  publish: {
    title: "Publish this sermon?",
    text: "Everyone who visits the church site can read it straight away.",
  },
  unpublish: {
    title: "Take this sermon off the site?",
    text: "Visitors can no longer open it. You can publish it again later.",
  },
  archive: {
    title: "Archive this sermon?",
    text: "It leaves the public site and the working lists. It can be restored as a draft.",
  },
};

/**
 * The editorial steps the API currently allows for this sermon. The buttons
 * come from the API's own `actions` list: this panel never works out
 * permissions, and the API re-checks whatever is pressed.
 */
export function WorkflowPanel({
  message,
  own,
  busy,
  blocked,
  onAct,
}: {
  message: MessageDetail;
  /** The viewer wrote it: approving is allowed, but says so. */
  own: boolean;
  busy: boolean;
  /** Unsaved edits: steps act on the saved version, so save first. */
  blocked: boolean;
  onAct: (action: MessageAction, note?: string) => void;
}) {
  const [note, setNote] = useState("");
  const [requesting, setRequesting] = useState(false);
  const selfApproval = own && message.actions.includes("approve");

  const step = (action: MessageAction) => {
    const Icon = ICONS[action];
    const question = QUESTIONS[action];
    const button = (
      <Button
        key={action}
        type="button"
        size="lg"
        variant={PRIMARY.includes(action) ? "default" : "outline"}
        className="w-full"
        disabled={busy || blocked}
        {...(question === undefined && action !== "requestChanges"
          ? { onClick: () => onAct(action) }
          : {})}
      >
        <Icon aria-hidden />
        {ACTION_LABELS[action]}
      </Button>
    );

    if (action === "requestChanges") {
      return (
        <Dialog key={action} open={requesting} onOpenChange={setRequesting}>
          <DialogTrigger asChild>{button}</DialogTrigger>
          <DialogContent>
            <form
              className="grid gap-5"
              onSubmit={(event) => {
                event.preventDefault();
                if (note.trim() === "") return;
                setRequesting(false);
                onAct("requestChanges", note.trim());
                setNote("");
              }}
            >
              <DialogHeader>
                <DialogTitle>Request changes</DialogTitle>
                <DialogDescription>
                  The sermon goes back to {message.author.name ?? "the author"}{" "}
                  with your note.
                </DialogDescription>
              </DialogHeader>
              <label className="flex flex-col gap-2 text-sm font-medium">
                What should change? (required)
                <Textarea
                  rows={5}
                  required
                  maxLength={2000}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </label>
              <DialogFooter>
                <DialogClose asChild>
                  <Button type="button" variant="outline">
                    Cancel
                  </Button>
                </DialogClose>
                <Button type="submit" disabled={note.trim() === ""}>
                  Send request
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      );
    }
    if (question === undefined) return button;
    return (
      <AlertDialog key={action}>
        <AlertDialogTrigger asChild>{button}</AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {action === "approve" && own
                ? "Approve your own sermon?"
                : question.title}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {action === "approve" && own
                ? "You wrote this sermon, so nobody else will have checked it. Ask another reviewer if one is available."
                : question.text}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant={
                action === "archive" || action === "unpublish"
                  ? "destructive"
                  : "default"
              }
              onClick={() => onAct(action)}
            >
              {action === "approve" && own
                ? "Approve my own sermon"
                : ACTION_LABELS[action]}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    );
  };

  return (
    <Card title="Review and publishing">
      {message.isLive && (
        <p className="flex items-center gap-2 text-sm font-medium text-success">
          <GlobeIcon aria-hidden className="size-4" />
          Live on the site
          {message.liveRevisionNumber !== null &&
            `, version ${message.liveRevisionNumber}`}
        </p>
      )}
      {message.hasUnpublishedChanges && (
        <Notice>
          The site still shows the last published version. Your edits go live
          only after they are submitted, approved and published again.
        </Notice>
      )}
      {selfApproval && (
        <Notice tone="warning">
          <strong className="font-semibold">You wrote this sermon.</strong> If
          you approve it, nobody else will have checked it.
        </Notice>
      )}
      {message.actions.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {message.status === "SUBMITTED"
            ? "A reviewer will look at this sermon next."
            : "There is nothing for you to do here right now."}
        </p>
      ) : (
        <div className="grid gap-2">
          {blocked && (
            <p className="text-sm text-muted-foreground">
              Save your changes before taking a step.
            </p>
          )}
          {[...message.actions]
            .sort(
              (a, b) =>
                Number(PRIMARY.includes(b)) - Number(PRIMARY.includes(a)),
            )
            .map(step)}
        </div>
      )}

      {message.reviews.length > 0 && (
        <div className="space-y-3 border-t pt-4">
          <h3 className="text-sm font-semibold">Review history</h3>
          <ol className="space-y-4 text-sm">
            {message.reviews.map((review) => {
              const approved = review.decision === "APPROVED";
              const Icon = approved ? CircleCheckIcon : MessageSquareTextIcon;
              return (
                <li key={review.id} className="flex gap-3">
                  <Icon
                    aria-hidden
                    className={`mt-0.5 size-4 shrink-0 ${approved ? "text-success" : "text-warning"}`}
                  />
                  <div className="min-w-0">
                    <p className="font-medium">
                      {approved ? "Approved" : "Changes requested"}
                      {review.reviewer.name !== null &&
                        ` by ${review.reviewer.name}`}
                    </p>
                    <p className="text-muted-foreground">
                      {formatTime(review.createdAt)}
                    </p>
                    {review.note !== null && (
                      <p className="mt-1.5 break-words whitespace-pre-wrap">
                        {review.note}
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </Card>
  );
}
