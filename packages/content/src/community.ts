/** Comment, display-name and announcement rules (pure). */
import { cleanLine, type TextResult } from "./fields.js";

export const COMMENT_LIMITS = {
  body: 2000,
  reason: 500,
  editWindowMinutes: 15,
  duplicateWindowMinutes: 10,
} as const;

export const DISPLAY_NAME_LIMITS = { min: 2, max: 50 } as const;

// Names that would pass for the church's own voice.
const RESERVED = /(^|[^a-z])(pastor|admin|administrator|moderator)([^a-z]|$)/i;
const LINK = /:\/\/|www\.|\.(com|org|net|io|co|info|biz|me|app|dev|ly)\b/i;

export function validateDisplayName(input: unknown): TextResult {
  const line = cleanLine(input, {
    label: "A display name",
    ...DISPLAY_NAME_LIMITS,
  });
  if (!line.ok) return line;
  if (LINK.test(line.value)) {
    return { ok: false, message: "A display name cannot contain a link." };
  }
  if (RESERVED.test(line.value)) {
    return { ok: false, message: "That display name is reserved." };
  }
  return line;
}

export const ANNOUNCEMENT_LIMITS = { title: 160, body: 5000 } as const;

export type AnnouncementStatus = "DRAFT" | "PUBLISHED" | "ARCHIVED";
export type AnnouncementAction = "publish" | "archive";

export function announcementTransition(
  status: AnnouncementStatus,
  action: AnnouncementAction,
): AnnouncementStatus | null {
  if (action === "publish") return status === "DRAFT" ? "PUBLISHED" : null;
  return status === "ARCHIVED" ? null : "ARCHIVED";
}

export const announcementActions = (
  status: AnnouncementStatus,
): AnnouncementAction[] =>
  (["publish", "archive"] as const).filter(
    (action) => announcementTransition(status, action) !== null,
  );

export const isAnnouncementAction = (
  value: unknown,
): value is AnnouncementAction => value === "publish" || value === "archive";

export type ModerationAction = "hide" | "restore" | "remove" | "dismiss";

export const isModerationAction = (value: unknown): value is ModerationAction =>
  value === "hide" ||
  value === "restore" ||
  value === "remove" ||
  value === "dismiss";
