/**
 * The editorial workflow, defined once. Pure: no database, no HTTP. The
 * service enforces exactly this table, and the API reports `allowedActions`
 * to the UI so it only shows what will work; the UI never decides.
 *
 *   DRAFT ──submit──▶ SUBMITTED ──approve──▶ APPROVED ──publish──▶ PUBLISHED
 *     ▲                  │  ▲                               │
 *     │ withdraw         │  └──── submit ◀── CHANGES_REQUESTED
 *     └──────────────────┘     requestChanges ──▶ ┘          │ unpublish
 *                                                            ▼
 *                                               UNPUBLISHED ──publish──▶
 *   any non-archived ──archive──▶ ARCHIVED ──restore──▶ DRAFT
 *
 * Editing: allowed in every status except SUBMITTED (the reviewer is reading
 * it: withdraw or request changes first) and ARCHIVED. Editing APPROVED,
 * PUBLISHED or UNPUBLISHED content INVALIDATES the approval: the message
 * returns to DRAFT and must be submitted and approved again. A live revision
 * (if any) stays publicly readable and untouched meanwhile.
 */
import type { MessageAction, MessageStatus } from "@repo/types";

export interface WorkflowFacts {
  status: MessageStatus;
  /** The caller authored this message. */
  isAuthor: boolean;
  /** content.submit */
  canSubmit: boolean;
  /** content.edit_own */
  canEditOwn: boolean;
  /** content.review */
  canReview: boolean;
  /** content.publish */
  canPublish: boolean;
  /** Review AND publish: editorial authority over every visible message. */
  isEditor: boolean;
  /** A revision is publicly readable now. */
  hasLive: boolean;
}

export interface Transition {
  /** The status after the action, or null when it stays the same. */
  to: MessageStatus | null;
}

export const EDITABLE_STATUSES: readonly MessageStatus[] = [
  "DRAFT",
  "CHANGES_REQUESTED",
  "APPROVED",
  "PUBLISHED",
  "UNPUBLISHED",
];

/** Statuses in which a content edit discards the approval. */
export const APPROVAL_INVALIDATED_BY_EDIT: readonly MessageStatus[] = [
  "APPROVED",
  "PUBLISHED",
  "UNPUBLISHED",
];

export function canEdit(facts: WorkflowFacts): boolean {
  if (!EDITABLE_STATUSES.includes(facts.status)) return false;
  return (facts.isAuthor && facts.canEditOwn) || facts.isEditor;
}

/** The status an action leads to, if the action is allowed at all. */
export function transitionFor(
  action: MessageAction,
  facts: WorkflowFacts,
): Transition | null {
  const { status } = facts;
  const author = facts.isAuthor && facts.canSubmit;
  switch (action) {
    case "submit":
      return (status === "DRAFT" || status === "CHANGES_REQUESTED") && author
        ? { to: "SUBMITTED" }
        : null;
    case "withdraw":
      return status === "SUBMITTED" && author ? { to: "DRAFT" } : null;
    case "requestChanges":
      return status === "SUBMITTED" && facts.canReview
        ? { to: "CHANGES_REQUESTED" }
        : null;
    case "approve":
      return status === "SUBMITTED" && facts.canReview
        ? { to: "APPROVED" }
        : null;
    case "publish":
      return (status === "APPROVED" || status === "UNPUBLISHED") &&
        facts.canPublish
        ? { to: "PUBLISHED" }
        : null;
    case "unpublish":
      // Possible whenever something is publicly readable, even while the
      // working copy is being edited (status DRAFT with a live revision).
      return facts.hasLive && facts.canPublish
        ? { to: status === "PUBLISHED" ? "UNPUBLISHED" : null }
        : null;
    case "archive":
      return status !== "ARCHIVED" && facts.canPublish
        ? { to: "ARCHIVED" }
        : null;
    case "restore":
      return status === "ARCHIVED" && facts.canPublish ? { to: "DRAFT" } : null;
  }
}

export const ALL_ACTIONS: readonly MessageAction[] = [
  "submit",
  "withdraw",
  "requestChanges",
  "approve",
  "publish",
  "unpublish",
  "archive",
  "restore",
];

export const allowedActions = (facts: WorkflowFacts): MessageAction[] =>
  ALL_ACTIONS.filter((action) => transitionFor(action, facts) !== null);

export const isMessageAction = (value: unknown): value is MessageAction =>
  typeof value === "string" &&
  (ALL_ACTIONS as readonly string[]).includes(value);
