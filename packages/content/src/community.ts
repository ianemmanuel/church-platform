/** Comment, display-name and announcement rules (pure). */
import { cleanLine, type TextResult } from "./fields.js";

export const COMMENT_LIMITS = {
  body: 2000,
  reason: 500,
  editWindowMinutes: 15,
  /** Per top-level comment. */
  replies: 100,
  duplicateWindowMinutes: 10,
} as const;

export const DISPLAY_NAME_LIMITS = { min: 2, max: 50 } as const;

// Characters that take no visible space: zero-width and other format or
// ignorable code points, and the blank braille pattern.
const INVISIBLE = /[\p{Default_Ignorable_Code_Point}\p{Cf}\u2800]/gu;

/** False when a reader would see nothing at all. */
export const hasVisibleText = (value: string): boolean =>
  value.replace(INVISIBLE, "").replace(/[\s\p{Cc}\p{M}]/gu, "") !== "";

// Names that would pass for the church's own voice.
const TITLES = ["pastor", "admin", "administrator", "moderator"];
const LINK = /:\/\/|www\.|\.(com|org|net|io|co|info|biz|me|app|dev|ly)\b/i;

/**
 * Refuses a title on its own ("Pastor John"), run together ("PastorJohn",
 * "pastorjohn", "johnpastor") or spread out ("P.a.s.t.o.r"). A title followed
 * by fewer than three letters is left alone ("Pastore", "Adminah"). Look-alike
 * letters from other alphabets and digit spellings are not detected.
 */
function isReserved(name: string): boolean {
  const words = name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2")
    .replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, "$1 $2")
    .toLowerCase()
    .split(/[^\p{L}]+/u)
    .filter(Boolean);
  const joined = words.join("");
  return (
    words.some((word) => TITLES.includes(word.replace(/s$/, ""))) ||
    TITLES.some(
      (title) =>
        joined === title ||
        joined.endsWith(title) ||
        (joined.startsWith(title) && joined.length >= title.length + 3),
    )
  );
}

function checkName(input: unknown, min: number): TextResult {
  const line = cleanLine(
    typeof input === "string"
      ? input.normalize("NFKC").replace(INVISIBLE, "")
      : input,
    { label: "A display name", min, max: DISPLAY_NAME_LIMITS.max },
  );
  if (!line.ok) return line;
  if (!hasVisibleText(line.value)) {
    return { ok: false, message: "A display name cannot be blank." };
  }
  if (LINK.test(line.value)) {
    return { ok: false, message: "A display name cannot contain a link." };
  }
  if (isReserved(line.value)) {
    return { ok: false, message: "That display name is reserved." };
  }
  return line;
}

export const validateDisplayName = (input: unknown): TextResult =>
  checkName(input, DISPLAY_NAME_LIMITS.min);

/**
 * A stored name as it may be shown to others, or null. The same rules apply to
 * a first name copied from Clerk, except that one letter is enough.
 */
export function publicName(input: string | null): string | null {
  const result = checkName(input ?? "", 1);
  return result.ok ? result.value : null;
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
