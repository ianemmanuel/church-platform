"use client";

import type { MessageAction, MessageDetail } from "@repo/types";
import { useState } from "react";
import {
  buttonClass,
  Card,
  inputClass,
  secondaryButtonClass,
} from "@/components/admin-ui";
import {
  ACTION_LABELS,
  CONFIRMED_ACTIONS,
  STATUS_LABELS,
} from "@/lib/content-messages";

/**
 * The editorial steps the API currently allows for this message. The buttons
 * come from the API's own `actions` list: this panel never works out
 * permissions, and the API re-checks whatever is pressed.
 */
export function WorkflowPanel({
  message,
  busy,
  blocked,
  onAct,
}: {
  message: MessageDetail;
  busy: boolean;
  /** Unsaved edits: steps act on the saved version, so save first. */
  blocked: boolean;
  onAct: (action: MessageAction, note?: string) => void;
}) {
  const [confirming, setConfirming] = useState<MessageAction | null>(null);
  const [note, setNote] = useState("");
  const canRequest = message.actions.includes("requestChanges");

  return (
    <Card title="Review and publishing">
      <p className="text-sm">
        Status: <strong>{STATUS_LABELS[message.status]}</strong>
        {message.isLive && (
          <>
            {" · "}
            <span>
              Live on the site
              {message.liveRevisionNumber !== null &&
                ` (revision ${message.liveRevisionNumber})`}
            </span>
          </>
        )}
      </p>
      {message.hasUnpublishedChanges && (
        <p className="rounded-md border bg-muted p-3 text-sm">
          The public site still shows the last published revision. Edits go live
          only after they are submitted, approved and published again.
        </p>
      )}
      {blocked && message.actions.length > 0 && (
        <p className="text-sm text-muted-foreground">
          Save your changes before taking a step.
        </p>
      )}

      {canRequest && (
        <label className="block space-y-1 text-sm font-medium">
          Note to the author (required to request changes)
          <textarea
            className={`${inputClass} block w-full`}
            rows={3}
            maxLength={2000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
      )}

      <div className="flex flex-wrap gap-2">
        {message.actions.map((action) => {
          const needsConfirm = CONFIRMED_ACTIONS.includes(action);
          const isConfirming = confirming === action;
          return (
            <button
              key={action}
              type="button"
              className={
                action === "approve" ||
                action === "publish" ||
                action === "submit"
                  ? buttonClass
                  : secondaryButtonClass
              }
              disabled={
                busy ||
                blocked ||
                (action === "requestChanges" && note.trim() === "")
              }
              onClick={() => {
                if (needsConfirm && !isConfirming) {
                  setConfirming(action);
                  return;
                }
                setConfirming(null);
                onAct(
                  action,
                  action === "requestChanges" || action === "approve"
                    ? note.trim() || undefined
                    : undefined,
                );
                if (action === "requestChanges" || action === "approve") {
                  setNote("");
                }
              }}
              onBlur={() => setConfirming(null)}
            >
              {isConfirming
                ? `Confirm: ${ACTION_LABELS[action]}`
                : ACTION_LABELS[action]}
            </button>
          );
        })}
        {message.actions.length === 0 && (
          <p className="text-sm text-muted-foreground">
            No steps are available to you right now.
          </p>
        )}
      </div>

      {message.reviews.length > 0 && (
        <div className="space-y-2 border-t pt-4">
          <h3 className="text-sm font-semibold">Review history</h3>
          <ul className="space-y-2 text-sm">
            {message.reviews.map((review) => (
              <li key={review.id} className="rounded-md border p-3">
                <p className="font-medium">
                  {review.decision === "APPROVED"
                    ? "Approved"
                    : "Changes requested"}
                  {review.reviewer.name !== null &&
                    ` by ${review.reviewer.name}`}
                  <span className="font-normal text-muted-foreground">
                    {" · "}
                    {new Date(review.createdAt).toLocaleString()}
                  </span>
                </p>
                {review.note !== null && (
                  <p className="mt-1 whitespace-pre-wrap">{review.note}</p>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
