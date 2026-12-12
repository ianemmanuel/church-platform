/** Plain-language text for the API's refusal codes. */
const MESSAGES: Record<string, string> = {
  UNAUTHENTICATED: "Your session has expired. Sign in again.",
  NOT_SYNCED:
    "Your account is still being set up. Please try again in a moment.",
  ACCOUNT_INACTIVE: "This account is not active.",
  RATE_LIMITED: "Too many requests. Please wait a minute and try again.",
  NOT_FOUND: "This could not be found.",
  NOT_ENROLLED: "Start this plan first.",
  NETWORK_ERROR: "The service could not be reached. Check your connection.",
  VERSION_CONFLICT:
    "This was changed somewhere else since you opened it. Nothing was overwritten.",
};

/** Codes whose API message is written for the member to read. */
const SHOW_API_MESSAGE = new Set([
  "INVALID_FIELD",
  "LIMIT_REACHED",
  "DUPLICATE",
  "EDIT_WINDOW_CLOSED",
  "COMMENTING_RESTRICTED",
  "CANNOT_REPORT",
  "REPLY_LIMIT",
  "NOT_AVAILABLE",
]);

export function memberMessage(code: string, error?: unknown): string {
  if (SHOW_API_MESSAGE.has(code) && error instanceof Error) {
    return error.message;
  }
  return MESSAGES[code] ?? "Something went wrong. Please try again.";
}
