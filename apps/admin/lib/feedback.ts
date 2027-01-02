/**
 * Short messages for the result codes the server actions put in the URL
 * (codes only: no free text from the URL is ever rendered).
 */
const NOTICES: Record<string, string> = {
  "invitation-sent": "Invitation sent.",
  "account-exists":
    "That address already has a privileged account. Appoint or add the existing account instead.",
  "invitation-rejected": "Clerk refused the invitation.",
  "clerk-unavailable": "Clerk could not be reached. Nothing was sent.",
  "invitation-unconfirmed":
    "The invitation's status is uncertain. Run pnpm admin:reconcile-invitations.",
  "invitation-revoked": "Invitation revoked.",
  "pastor-appointed":
    "Pastor appointed. Check their official name and choose what they can do.",
  "pastor-ended": "The Pastor's appointment has ended.",
  "permissions-saved": "Permissions saved.",
  "status-saved": "Status saved.",
  "contributor-added":
    "The account is now a Contributor. Open their details to set their official name and permissions.",
  "name-saved": "Name saved.",
  "comment-updated": "Comment updated.",
  "restriction-added": "The member can no longer comment.",
  "restriction-lifted": "The member can comment again.",
};

const ERRORS: Record<string, string> = {
  FORBIDDEN: "You do not have permission for this action.",
  UNAUTHENTICATED: "Your session has expired. Sign in again.",
  INVALID_REQUEST: "The request was not valid.",
  NOT_FOUND: "Not found.",
  NETWORK_ERROR: "The API could not be reached.",
  INVALID_EMAIL: "Enter a valid email address.",
  INVALID_NAME:
    "Enter a first and a last name, each up to 60 characters and without symbols such as < > @ /.",
  NAME_FROM_SIGN_IN:
    "A platform administrator's name comes from their sign-in account.",
  ACTIVE_PASTOR_EXISTS:
    "A Pastor is active. Tick explicit replacement to appoint or invite a successor.",
  PENDING_APPOINTMENT_EXISTS:
    "A Pastor invitation is pending. Revoke it first.",
  ALREADY_PASTOR: "This account is already the Pastor.",
  USER_NOT_ELIGIBLE:
    "Only an active privileged account (not suspended, banned or deleted) qualifies.",
  NO_ACTIVE_PASTOR: "There is no active Pastor.",
  NOT_ACTIVE: "There is no active Pastor.",
  OUTSTANDING_INVITATION_EXISTS:
    "An invitation for this person is already outstanding.",
  NOT_REVOCABLE: "This invitation is no longer outstanding.",
  INVITATIONS_UNAVAILABLE: "Invitations are not configured on the server.",
  PERMISSION_OUTSIDE_POOL: "That permission is not available for this role.",
  UNKNOWN_PERMISSION: "Unknown permission.",
  PROTECTED_ACCOUNT:
    "SUPER_ADMIN accounts can only be changed from the terminal.",
  ACCOUNT_DEACTIVATED: "This account was deleted in Clerk.",
  ALREADY_CONTRIBUTOR: "This account is already a Contributor.",
  CONTRIBUTOR_REMOVED: "This Contributor was removed.",
  INVALID_TRANSITION: "This was already changed. Reload the page.",
};

export function feedbackFor(params: {
  notice?: string | string[] | undefined;
  error?: string | string[] | undefined;
}): { kind: "notice" | "error"; text: string } | null {
  const notice = Array.isArray(params.notice)
    ? params.notice[0]
    : params.notice;
  const error = Array.isArray(params.error) ? params.error[0] : params.error;
  if (error !== undefined && /^[A-Z_]{1,64}$/.test(error)) {
    return {
      kind: "error",
      text: ERRORS[error] ?? `The request was refused (${error}).`,
    };
  }
  if (notice !== undefined && notice in NOTICES) {
    return { kind: "notice", text: NOTICES[notice] ?? "" };
  }
  return null;
}
