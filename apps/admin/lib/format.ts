import type { AccountStatus, InvitationSummary } from "@repo/types";

/** Dates on the server and in the browser read the same: English, UTC. */
const day = new Intl.DateTimeFormat("en", {
  dateStyle: "medium",
  timeZone: "UTC",
});
const time = new Intl.DateTimeFormat("en", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});
export const formatDay = (iso: string): string => day.format(new Date(iso));
export const formatTime = (iso: string): string =>
  `${time.format(new Date(iso))} UTC`;

/** "5 min ago", "3 h ago", "2 days ago", then the date. */
export function ago(iso: string, now = Date.now()): string {
  const minutes = Math.floor((now - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return days < 7
    ? `${days} ${days === 1 ? "day" : "days"} ago`
    : formatDay(iso);
}

export const initials = (name: string | null): string =>
  (name ?? "?")
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");

export const ROLE_NAMES = {
  SUPER_ADMIN: "Platform administrator",
  PASTOR: "Pastor",
  CONTRIBUTOR: "Contributor",
} as const;

export const ACCOUNT_STATUS: Record<AccountStatus, string> = {
  ACTIVE: "Active",
  SUSPENDED: "Suspended",
  BANNED: "Banned",
  DELETED: "Deleted",
  DEACTIVATED: "Deactivated",
  NOT_SYNCED: "Not synced yet",
};

export const INVITATION_STATUS: Record<InvitationSummary["status"], string> = {
  SENDING: "Sending",
  PENDING: "Waiting for a reply",
  ACCEPTED: "Accepted",
  EXPIRED: "Expired",
  REVOKED: "Withdrawn",
  FAILED: "Not sent",
};
