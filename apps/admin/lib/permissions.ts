import type { PermissionKey } from "@repo/types";

/**
 * Permissions in plain words, for people. The API's catalogue stays the
 * authority on what each one allows; a new key will not compile until it is
 * described here.
 */
export const PERMISSION_TEXT: Record<
  PermissionKey,
  { label: string; detail: string }
> = {
  "content.submit": {
    label: "Write sermons",
    detail: "Start new sermons and send them for review.",
  },
  "content.edit_own": {
    label: "Edit own sermons",
    detail: "Change sermons, but only one’s own.",
  },
  "content.review": {
    label: "Review sermons",
    detail: "Approve submitted sermons, ask for changes or turn them down.",
  },
  "content.publish": {
    label: "Publish sermons",
    detail: "Put approved sermons on the public site, or take them off.",
  },
  "contributors.view": {
    label: "See Contributors",
    detail: "See who writes sermons, what they may do and who is invited.",
  },
  "contributors.invite": {
    label: "Invite Contributors",
    detail: "Send invitations, and withdraw those still waiting.",
  },
  "contributors.manage": {
    label: "Manage Contributors",
    detail:
      "Set their names, suspend, reactivate or remove them, and choose what they may do.",
  },
  "plans.manage": {
    label: "Manage reading plans",
    detail: "Write, publish, unpublish and archive reading plans.",
  },
  "announcements.manage": {
    label: "Manage announcements",
    detail: "Write, publish and archive church news.",
  },
  "comments.moderate": {
    label: "Moderate comments",
    detail:
      "Handle reported comments, and stop a member from commenting if needed.",
  },
  "audit.view": {
    label: "See the audit log",
    detail: "Read who changed roles, accounts and published content.",
  },
  "analytics.view": {
    label: "See analytics",
    detail: "See anonymous totals, never what one person reads.",
  },
  "pastor.appoint": {
    label: "Appoint the Pastor",
    detail:
      "Invite, appoint, name or replace the Pastor, and end an appointment.",
  },
  "users.view": {
    label: "See accounts",
    detail: "See every administration account, its status and its role.",
  },
  "users.manage": {
    label: "Manage accounts",
    detail:
      "Suspend or reactivate accounts and members, and make someone a Contributor.",
  },
  "permissions.manage": {
    label: "Choose what the Pastor can do",
    detail: "Turn the Pastor’s individual permissions on or off.",
  },
};
