/**
 * Administration contracts (privileged API, `/v1/admin/...`).
 *
 * These describe what the API reports. They never carry authority: the API
 * recomputes every caller's roles and permissions from its own database on
 * each request, and ignores any role or permission a client sends.
 */

/** The three roles. Each role is also the name of a permission pool. */
export type RoleName = "SUPER_ADMIN" | "PASTOR" | "CONTRIBUTOR";
export type PermissionPool = RoleName;

/** Every registered permission (the catalogue lives in the API). */
export type PermissionKey =
  // CONTRIBUTOR pool
  | "content.submit"
  | "content.edit_own"
  // PASTOR pool
  | "content.review"
  | "content.publish"
  | "contributors.view"
  | "contributors.invite"
  | "contributors.manage"
  | "plans.manage"
  | "announcements.manage"
  | "comments.moderate"
  | "analytics.view"
  // SUPER_ADMIN pool
  | "pastor.appoint"
  | "audit.view"
  | "users.view"
  | "users.manage"
  | "permissions.manage";

export interface PermissionDefinition {
  key: PermissionKey;
  pool: PermissionPool;
  description: string;
}

/** `GET /v1/admin/permissions` */
export interface PermissionCatalogueResponse {
  permissions: PermissionDefinition[];
}

/**
 * Account state as the API sees it. Anything but ACTIVE means no
 * permissions. NOT_SYNCED: signed in, but the webhook has not delivered the
 * account yet.
 */
export type AccountStatus =
  "ACTIVE" | "SUSPENDED" | "DEACTIVATED" | "BANNED" | "DELETED" | "NOT_SYNCED";

export type ContributorStatus = "ACTIVE" | "SUSPENDED" | "REMOVED";

/**
 * Whether this account belongs in the administration app at all.
 * SETTING_UP: not synchronised yet, or its invitation is still being confirmed.
 * NONE: signed in to the privileged application but never provisioned.
 */
export type AdminAccess = "GRANTED" | "SETTING_UP" | "NONE";

/** The Pastor's or a Contributor's name, as the church set it. */
export interface StaffName {
  firstName: string;
  lastName: string;
}

/** One privileged account, as its details are shown to people. */
export interface StaffProfile {
  id: string;
  /** The name in use: the official one, else the sign-in account's. */
  name: string | null;
  email: string | null;
  /** Null until an administrator or the Pastor has set it. */
  officialName: StaffName | null;
  /** The name on the sign-in account. Platform administrators use this one. */
  signInName: string | null;
  accountStatus: AccountStatus;
  accountSince: string;
  /** Sermons by this person that are on the public site. */
  publishedSermons: number;
  /** Whether the caller may set the official name. */
  canEditName: boolean;
}

/** `GET /v1/admin/me/profile`: the caller's own details, whatever their role. */
export interface OwnProfileResponse {
  /** Null until webhook sync has created the account. */
  profile: StaffProfile | null;
  /** When the current appointment began, for the Pastor. */
  pastorSince: string | null;
  /** When the current membership began, for a Contributor. */
  contributorSince: string | null;
}

/** `GET /v1/admin/me`: the caller's effective authority. */
export interface MeResponse {
  access: AdminAccess;
  userId: string | null;
  name: string | null;
  accountStatus: AccountStatus;
  /** Effective roles (empty unless the account is ACTIVE). */
  roles: RoleName[];
  /** Effective permissions, computed by the API for this request. */
  permissions: PermissionKey[];
  /** The caller's current Contributor membership, if any. */
  contributorStatus: ContributorStatus | null;
}

export interface InvitationSummary {
  id: string;
  purpose: "PASTOR" | "CONTRIBUTOR";
  /** Null only on invitations sent before names were asked for. */
  name: string | null;
  email: string;
  status: "SENDING" | "PENDING" | "ACCEPTED" | "EXPIRED" | "REVOKED" | "FAILED";
  createdAt: string;
  expiresAt: string | null;
}

export interface UserReference {
  id: string;
  name: string | null;
  email: string | null;
}

export interface AppointmentSummary {
  id: string;
  status: "PENDING" | "ACTIVE" | "ENDED" | "CANCELLED";
  user: UserReference | null;
  activatedAt: string | null;
  endedAt: string | null;
  endReason: string | null;
  permissions: PermissionKey[];
}

/** `GET /v1/admin/pastor` (pastor.appoint) */
export interface PastorOverviewResponse {
  active: AppointmentSummary | null;
  /** The active Pastor's details. */
  activeProfile: StaffProfile | null;
  pendingInvitation: InvitationSummary | null;
  history: AppointmentSummary[];
  /** Active privileged accounts that could be appointed directly. */
  candidates: UserReference[];
}

export interface ContributorSummary {
  membershipId: string;
  user: UserReference;
  /** False: the name shown still comes from the sign-in account. */
  officialNameSet: boolean;
  status: ContributorStatus;
  accountStatus: AccountStatus;
  permissions: PermissionKey[];
}

/** `GET /v1/admin/contributors` (contributors.view) */
export interface ContributorsResponse {
  contributors: ContributorSummary[];
  pendingInvitations: InvitationSummary[];
}

/** `GET /v1/admin/contributors/:membershipId` (contributors.view) */
export interface ContributorDetailResponse {
  membershipId: string;
  profile: StaffProfile;
  status: ContributorStatus;
  contributorSince: string;
  removedAt: string | null;
  permissions: PermissionKey[];
  /** True when this is the caller: nobody manages their own membership. */
  isSelf: boolean;
}

export interface PrivilegedUserSummary extends UserReference {
  accountStatus: AccountStatus;
  roles: RoleName[];
  contributorStatus: ContributorStatus | null;
  contributorMembershipId: string | null;
}

/** `GET /v1/admin/users` (users.view) */
export interface UsersResponse {
  users: PrivilegedUserSummary[];
}

/** Result of creating an invitation. */
export interface InvitationCreatedResponse {
  invitationId: string;
  status:
    | "pending"
    | "account-exists"
    | "rejected"
    | "clerk-unavailable"
    | "unconfirmed";
}

/** A suspended PUBLIC member. Deliberately carries no email or surname. */
export interface SuspendedMember {
  userId: string;
  /** The name shown beside their comments. */
  name: string;
  memberSince: string;
}

export interface SuspendedMemberListResponse {
  items: SuspendedMember[];
  page: number;
  pageSize: number;
  total: number;
}

// ---- Audit log (SUPER_ADMIN only) -------------------------------------------

export type AuditSource = "ADMIN_APP" | "CLI" | "CLERK_WEBHOOK";

export type AuditTargetType =
  | "user"
  | "invitation"
  | "sermon"
  | "reading_plan"
  | "announcement"
  | "comment";

export type AuditAction =
  | "invitation.created"
  | "invitation.accepted"
  | "invitation.revoked"
  | "invitation.expired"
  | "invitation.failed"
  | "root_invitation.requested"
  | "account.created"
  | "account.banned"
  | "account.unbanned"
  | "account.deleted"
  | "account.suspended"
  | "account.reactivated"
  | "account.name_changed"
  | "super_admin.granted"
  | "super_admin.revoked"
  | "pastor.appointed"
  | "pastor.removed"
  | "pastor.appointment_cancelled"
  | "contributor.added"
  | "contributor.suspended"
  | "contributor.reactivated"
  | "contributor.removed"
  | "permissions.changed"
  | "sermon.submitted"
  | "sermon.withdrawn"
  | "sermon.changes_requested"
  | "sermon.approved"
  | "sermon.approval_discarded"
  | "sermon.published"
  | "sermon.unpublished"
  | "sermon.archived"
  | "sermon.restored"
  | "plan.published"
  | "plan.unpublished"
  | "plan.archived"
  | "plan.updated"
  | "announcement.published"
  | "announcement.archived"
  | "announcement.updated"
  | "comment.hidden"
  | "comment.restored"
  | "comment.removed"
  | "comment.reports_dismissed"
  | "member.restricted"
  | "member.restriction_lifted";

export interface AuditEventDto {
  id: string;
  occurredAt: string;
  source: AuditSource;
  action: AuditAction;
  /** Null for terminal commands and Clerk webhooks. */
  actor: { userId: string; name: string | null } | null;
  target: {
    type: AuditTargetType;
    id: string | null;
    /** Current name or title, looked up when the log is read. */
    label: string | null;
  };
  metadata: Record<string, unknown>;
  requestId: string | null;
}

export interface AuditListResponse {
  items: AuditEventDto[];
  page: number;
  pageSize: number;
  total: number;
  /** Choices for the filters: only what the log actually contains. */
  actions: AuditAction[];
  actors: { userId: string; name: string | null }[];
}
