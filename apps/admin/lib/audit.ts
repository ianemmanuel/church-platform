import type { AuditAction, AuditEventDto, AuditSource } from "@repo/types";

/** Audit actions in plain words. A new action will not compile until named. */
export const AUDIT_ACTIONS: Record<AuditAction, string> = {
  "invitation.created": "Created an invitation",
  "invitation.accepted": "Invitation accepted",
  "invitation.revoked": "Withdrew an invitation",
  "invitation.expired": "Invitation expired",
  "invitation.failed": "Invitation failed",
  "root_invitation.requested": "Requested the first administrator invitation",
  "account.created": "Administration account created",
  "account.banned": "Account banned",
  "account.unbanned": "Account unbanned",
  "account.deleted": "Account deleted",
  "account.suspended": "Suspended an account",
  "account.reactivated": "Reactivated an account",
  "account.name_changed": "Changed someone’s official name",
  "super_admin.granted": "Granted platform administrator",
  "super_admin.revoked": "Revoked platform administrator",
  "pastor.appointed": "Pastor appointed",
  "pastor.removed": "Pastor appointment ended",
  "pastor.appointment_cancelled": "Pastor appointment cancelled",
  "contributor.added": "Contributor added",
  "contributor.suspended": "Suspended a Contributor",
  "contributor.reactivated": "Reactivated a Contributor",
  "contributor.removed": "Removed a Contributor",
  "permissions.changed": "Changed permissions",
  "sermon.submitted": "Submitted a sermon",
  "sermon.withdrawn": "Withdrew a sermon",
  "sermon.changes_requested": "Asked for changes to a sermon",
  "sermon.approved": "Approved a sermon",
  "sermon.approval_discarded": "Edit discarded an approval",
  "sermon.published": "Published a sermon",
  "sermon.unpublished": "Unpublished a sermon",
  "sermon.archived": "Archived a sermon",
  "sermon.restored": "Restored a sermon",
  "plan.published": "Published a reading plan",
  "plan.unpublished": "Unpublished a reading plan",
  "plan.archived": "Archived a reading plan",
  "plan.updated": "Edited a published reading plan",
  "announcement.published": "Published an announcement",
  "announcement.archived": "Archived an announcement",
  "announcement.updated": "Edited a published announcement",
  "comment.hidden": "Hid a comment",
  "comment.restored": "Restored a comment",
  "comment.removed": "Removed a comment",
  "comment.reports_dismissed": "Dismissed comment reports",
  "member.restricted": "Stopped a member commenting",
  "member.restriction_lifted": "Let a member comment again",
};

export const AUDIT_TARGETS: Record<AuditEventDto["target"]["type"], string> = {
  user: "Account",
  invitation: "Invitation",
  sermon: "Sermon",
  reading_plan: "Reading plan",
  announcement: "Announcement",
  comment: "Comment",
};

const SYSTEM_ACTORS: Record<Exclude<AuditSource, "ADMIN_APP">, string> = {
  CLI: "Server terminal",
  CLERK_WEBHOOK: "Sign-in service (automatic)",
};

export function actorName(event: AuditEventDto): string {
  if (event.source !== "ADMIN_APP") return SYSTEM_ACTORS[event.source];
  return event.actor?.name ?? "Unnamed account";
}

/** `permissions.changed` → readable pairs; everything else stays as stored. */
export function metadataRows(event: AuditEventDto): [string, string][] {
  return Object.entries(event.metadata).map(([key, value]) => [
    key,
    Array.isArray(value)
      ? value.join(", ") || "none"
      : typeof value === "string"
        ? value
        : JSON.stringify(value),
  ]);
}
