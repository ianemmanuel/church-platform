import type { MessageAction, MessageStatus } from "@repo/types";

/** Plain-language results for the API's error codes (codes only, never URL text). */
const ERRORS: Record<string, string> = {
  VERSION_CONFLICT:
    "Someone else changed this message. Reload the page to see the latest version; your unsaved text is still in the editor.",
  NOT_EDITABLE: "This message cannot be edited in its current state.",
  INVALID_TRANSITION:
    "That step is not possible in the message's current state.",
  INCOMPLETE: "Add a title, a short summary and the message text first.",
  NOTE_REQUIRED: "Say what the author should change.",
  NOT_APPROVED: "This message is not approved.",
  COVER_NOT_AVAILABLE:
    "That image cannot be used. Remove it and upload it again.",
  COVER_UNAVAILABLE: "The cover image is no longer available. Choose it again.",
  INVALID_FIELD: "One of the fields is not valid.",
  FORBIDDEN: "You do not have permission for this.",
  UNAUTHENTICATED: "Your session has expired. Sign in again.",
  NOT_FOUND: "This message was not found.",
  NETWORK_ERROR: "The API could not be reached. Try again.",
  UNSUPPORTED_TYPE: "Only JPEG, PNG and WebP images can be uploaded.",
  EXTENSION_MISMATCH: "The file extension does not match the image type.",
  FILE_TOO_LARGE: "Images are limited to 5 MB.",
  BAD_SIZE: "The file is empty or its size is not valid.",
  BAD_FILE_NAME: "The file name is not valid.",
  TYPE_MISMATCH: "The uploaded file is not the type that was authorized.",
  NOT_AN_IMAGE: "That file is not a valid image.",
  DIMENSIONS: "The image dimensions are too large (8000 px at most).",
  NOT_UPLOADED: "The file did not arrive in storage. Try uploading again.",
  UPLOAD_EXPIRED: "The upload expired. Choose the file again.",
  UPLOAD_CLOSED: "This upload was discarded. Choose the file again.",
  TOO_MANY_UPLOADS: "Too many unused uploads. Remove some, then try again.",
  STORAGE_NOT_CONFIGURED: "Image storage is not configured on this server.",
  STORAGE_UNAVAILABLE: "Image storage is not available right now.",
  RATE_LIMITED: "Too many requests. Wait a moment and try again.",
};

export function contentErrorMessage(code: string): string {
  return Object.hasOwn(ERRORS, code)
    ? (ERRORS[code] as string)
    : "Something went wrong. Nothing was changed.";
}

export const STATUS_LABELS: Record<MessageStatus, string> = {
  DRAFT: "Draft",
  SUBMITTED: "In review",
  CHANGES_REQUESTED: "Changes requested",
  APPROVED: "Approved",
  PUBLISHED: "Published",
  UNPUBLISHED: "Unpublished",
  ARCHIVED: "Archived",
};

export const ACTION_LABELS: Record<MessageAction, string> = {
  submit: "Submit for review",
  withdraw: "Withdraw from review",
  requestChanges: "Request changes",
  approve: "Approve",
  publish: "Publish",
  unpublish: "Unpublish",
  archive: "Archive",
  restore: "Restore as draft",
};

/** Actions that change what the public sees, or are hard to undo. */
export const CONFIRMED_ACTIONS: readonly MessageAction[] = [
  "publish",
  "unpublish",
  "archive",
];
