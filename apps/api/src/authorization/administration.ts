/**
 * Authorized administration operations: the ONLY way HTTP routes reach the
 * Pastor office, invitations, Contributor memberships, account status and
 * permission assignments.
 *
 * Every method takes the caller's Principal (resolved from the database for
 * this request) and checks the required PERMISSION itself, so the check holds
 * even if a route forgets its middleware or another caller is added later.
 * The role an operation confers is fixed here (e.g. inviteContributor always
 * creates a CONTRIBUTOR invitation); clients never choose it.
 *
 * Assignment rules (also enforced by CHECK constraints in PostgreSQL):
 *   - SUPER_ADMIN-pool permissions are never assigned (SUPER_ADMIN has all);
 *   - the Pastor appointment: PASTOR + CONTRIBUTOR pools (permissions.manage);
 *   - a Contributor membership: CONTRIBUTOR pool (contributors.manage);
 *   - nobody changes their own permissions, status, roles or official name;
 *   - a manager can newly grant only permissions they hold themselves.
 */
import type { AdminAccess } from "@repo/types";
import { adminAccess } from "./access.js";
import { recordAudit, staffAudit } from "../audit/audit.js";
import { validateOfficialName } from "@repo/content";
import {
  ContributorStatus,
  ExternalIdentityStatus,
  IdentityDomain,
  InvitationPurpose,
  InvitationStatus,
  PastorAppointmentStatus,
  PastorOfficeSlot,
  UserStatus,
  type DatabaseClient,
  type Prisma,
} from "@repo/db";
import type {
  AppointmentSummary,
  ContributorDetailResponse,
  ContributorsResponse,
  InvitationCreatedResponse,
  InvitationSummary,
  OwnProfileResponse,
  PastorOverviewResponse,
  PermissionDefinition,
  RoleName,
  StaffProfile,
  UserReference,
  UsersResponse,
  SuspendedMemberListResponse,
} from "@repo/types";
import { activateContributorMembership } from "../contributors/contributor-memberships.js";
import { memberName, nameSelect } from "../community/names.js";
import { lock, LockKeys } from "../infrastructure/advisory-locks.js";
import {
  InvitationError,
  type InvitationService,
} from "../invitations/invitations.js";
import {
  appointPastor,
  endActivePastorAppointment,
  findActiveAppointment,
  PastorAppointmentError,
} from "../pastor/pastor-appointments.js";
import {
  isAssignableTo,
  isPermissionKey,
  PERMISSION_CATALOGUE,
  type AssignableRole,
  type PermissionKey,
} from "./permissions.js";
import {
  accountStatusOf,
  assertPermission,
  AuthorizationError,
  displayName,
  fullName,
  hasPermission,
  type Principal,
} from "./principal.js";

type Transaction = Prisma.TransactionClient;

/** A refusal that is safe to report to the (authorized) caller. */
export class AdministrationError extends Error {
  constructor(
    readonly status: 400 | 404 | 409 | 503,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "AdministrationError";
  }
}

const OUTSTANDING_INVITATION = [
  InvitationStatus.SENDING,
  InvitationStatus.PENDING,
];

/** An official name as requested; the service validates it. */
interface RequestedName {
  firstName: string;
  lastName: string;
}

export interface AdministrationService {
  permissionCatalogue(): readonly PermissionDefinition[];
  /** Whether the caller was provisioned for the administration app. */
  access(actor: Principal): Promise<AdminAccess>;
  /** The caller's own details; needs no permission. */
  ownProfile(actor: Principal): Promise<OwnProfileResponse>;
  /** Names the active Pastor (pastor.appoint) or a Contributor (contributors.manage). */
  setOfficialName(
    actor: Principal,
    userId: string,
    name: RequestedName,
  ): Promise<void>;
  pastorOverview(actor: Principal): Promise<PastorOverviewResponse>;
  invitePastor(
    actor: Principal,
    params: RequestedName & { email: string; replaceActive: boolean },
  ): Promise<InvitationCreatedResponse>;
  appointExistingPastor(
    actor: Principal,
    params: { userId: string; replaceActive: boolean },
  ): Promise<{ appointmentId: string }>;
  endPastorAppointment(actor: Principal): Promise<{ appointmentId: string }>;
  setPastorPermissions(
    actor: Principal,
    permissions: readonly unknown[],
  ): Promise<{ permissions: PermissionKey[] }>;
  listUsers(actor: Principal): Promise<UsersResponse>;
  /** Public members only: staff accounts are listed by `listUsers`. */
  listSuspendedMembers(
    actor: Principal,
    params: { page: number; pageSize: number },
  ): Promise<SuspendedMemberListResponse>;
  setUserStatus(
    actor: Principal,
    userId: string,
    status: "ACTIVE" | "SUSPENDED",
  ): Promise<void>;
  addExistingContributor(
    actor: Principal,
    userId: string,
  ): Promise<{ result: "created" }>;
  listContributors(actor: Principal): Promise<ContributorsResponse>;
  contributorDetail(
    actor: Principal,
    membershipId: string,
  ): Promise<ContributorDetailResponse>;
  inviteContributor(
    actor: Principal,
    params: RequestedName & { email: string },
  ): Promise<InvitationCreatedResponse>;
  revokeInvitation(
    actor: Principal,
    invitationId: string,
  ): Promise<{ clerk: "revoked" | "retry-pending" | "not-created" }>;
  setContributorStatus(
    actor: Principal,
    membershipId: string,
    status: "ACTIVE" | "SUSPENDED" | "REMOVED",
  ): Promise<void>;
  setContributorPermissions(
    actor: Principal,
    membershipId: string,
    permissions: readonly unknown[],
  ): Promise<{ permissions: PermissionKey[] }>;
}

export interface AdministrationDeps {
  db: DatabaseClient;
  /** Undefined when the privileged Clerk secret is not configured. */
  invitations: InvitationService | undefined;
}

const userInclude = { externalIdentity: true } as const;
type UserWithIdentity = Prisma.UserGetPayload<{ include: typeof userInclude }>;

const userRef = (user: UserWithIdentity): UserReference => ({
  id: user.id,
  name: displayName(user),
  email: user.externalIdentity?.primaryEmail ?? null,
});

const accountOf = (user: UserWithIdentity) =>
  user.externalIdentity === null
    ? "NOT_SYNCED"
    : accountStatusOf(user.externalIdentity, user);

/** What decides who may name an account, loaded with it. */
const profileInclude = {
  externalIdentity: true,
  superAdminGrant: true,
  pastorAppointments: { where: { status: PastorAppointmentStatus.ACTIVE } },
  contributorships: { where: { status: { not: ContributorStatus.REMOVED } } },
} as const;
type ProfileUser = Prisma.UserGetPayload<{ include: typeof profileInclude }>;

/**
 * The permission needed to set this person's official name, or null when they
 * are neither the active Pastor nor a current Contributor. The Pastor's name
 * is the administrator's to set, even if the Pastor is also a Contributor.
 */
const namePermission = (user: ProfileUser): PermissionKey | null =>
  user.pastorAppointments.length > 0
    ? "pastor.appoint"
    : user.contributorships.length > 0
      ? "contributors.manage"
      : null;

async function staffProfile(
  db: DatabaseClient,
  actor: Principal,
  user: ProfileUser,
): Promise<StaffProfile> {
  const needed = namePermission(user);
  return {
    ...userRef(user),
    officialName:
      user.officialFirstName === null || user.officialLastName === null
        ? null
        : {
            firstName: user.officialFirstName,
            lastName: user.officialLastName,
          },
    signInName: fullName(user),
    accountStatus: accountOf(user),
    accountSince: user.createdAt.toISOString(),
    publishedSermons: await db.message.count({
      where: { authorId: user.id, liveRevisionId: { not: null } },
    }),
    canEditName:
      needed !== null &&
      hasPermission(actor, needed) &&
      user.superAdminGrant === null &&
      user.id !== actor.userId,
  };
}

const invitationSummary = (row: {
  id: string;
  purpose: InvitationPurpose;
  firstName: string | null;
  lastName: string | null;
  email: string;
  status: InvitationStatus;
  createdAt: Date;
  expiresAt: Date | null;
}): InvitationSummary => ({
  id: row.id,
  purpose: row.purpose,
  name: fullName(row),
  email: row.email,
  status: row.status,
  createdAt: row.createdAt.toISOString(),
  expiresAt: row.expiresAt?.toISOString() ?? null,
});

const assignedKeys = (rows: readonly { permission: string }[]) =>
  rows.map((r) => r.permission).filter(isPermissionKey);

function refuseSelf(actor: Principal, targetUserId: string | null): void {
  if (targetUserId !== null && actor.userId === targetUserId) {
    throw new AuthorizationError("self");
  }
}

/** Validates a requested permission set for a grant of `role`. */
function validateRequested(
  role: AssignableRole,
  requested: readonly unknown[],
): PermissionKey[] {
  const keys = new Set<PermissionKey>();
  for (const value of requested) {
    if (!isPermissionKey(value)) {
      throw new AdministrationError(
        400,
        "UNKNOWN_PERMISSION",
        "The request names a permission that does not exist.",
      );
    }
    if (!isAssignableTo(role, value)) {
      throw new AdministrationError(
        400,
        "PERMISSION_OUTSIDE_POOL",
        `${value} cannot be assigned to a ${role.toLowerCase()}.`,
      );
    }
    keys.add(value);
  }
  return [...keys].sort();
}

/** Replaces a grant's assignments; newly added ones must be held by the actor. */
async function replaceAssignments(
  tx: Transaction,
  actor: Principal,
  target: { pastorAppointmentId: string } | { contributorMembershipId: string },
  desired: readonly PermissionKey[],
  /** Whose authority changes, and in which role. */
  holder: { userId: string; role: AssignableRole },
): Promise<void> {
  const existing = new Set(
    assignedKeys(await tx.permissionAssignment.findMany({ where: target })),
  );
  for (const key of desired) {
    if (!existing.has(key) && !hasPermission(actor, key)) {
      // No delegation beyond one's own authority.
      throw new AuthorizationError(key);
    }
  }
  await tx.permissionAssignment.deleteMany({
    where: { ...target, permission: { notIn: [...desired] } },
  });
  await tx.permissionAssignment.createMany({
    data: desired.map((permission) => ({ ...target, permission })),
    skipDuplicates: true,
  });
  const granted = desired.filter((key) => !existing.has(key));
  const revoked = [...existing].filter((key) => !desired.includes(key));
  if (granted.length === 0 && revoked.length === 0) return;
  await recordAudit(tx, staffAudit(actor), {
    action: "permissions.changed",
    targetType: "user",
    targetId: holder.userId,
    metadata: { role: holder.role, granted, revoked },
  });
}

function fromInvitationError(error: unknown): never {
  if (error instanceof InvitationError) {
    const map: Record<string, [400 | 404 | 409 | 503, string]> = {
      INVALID_EMAIL: [400, "Enter a valid email address."],
      INVALID_NAME: [400, "Enter a valid first and last name."],
      OUTSTANDING_INVITATION_EXISTS: [
        409,
        "An invitation for this person is already outstanding.",
      ],
      ACTIVE_PASTOR_EXISTS: [
        409,
        "A Pastor is active. Choose explicit replacement to invite a successor.",
      ],
      PENDING_APPOINTMENT_EXISTS: [
        409,
        "A Pastor invitation is already pending. Revoke it first.",
      ],
      CLERK_NOT_CONFIGURED: [503, "Invitations are not configured."],
      NOT_FOUND: [404, "Invitation not found."],
      NOT_REVOCABLE: [409, "This invitation is no longer outstanding."],
    };
    const [status, message] = map[error.code] ?? [409, error.message];
    throw new AdministrationError(status, error.code, message);
  }
  throw error;
}

function fromPastorError(error: unknown): never {
  if (error instanceof PastorAppointmentError) {
    const messages: Record<string, string> = {
      ACTIVE_PASTOR_EXISTS:
        "A Pastor is active. Choose explicit replacement to appoint a successor.",
      PENDING_APPOINTMENT_EXISTS: "A Pastor invitation is pending.",
      USER_NOT_ELIGIBLE:
        "Only an active privileged account (not suspended, banned or deleted) can be appointed.",
      ALREADY_PASTOR: "This account is already the Pastor.",
      NOT_ACTIVE: "There is no active Pastor.",
    };
    throw new AdministrationError(
      409,
      error.code,
      messages[error.code] ?? error.message,
    );
  }
  throw error;
}

export function createAdministrationService(
  deps: AdministrationDeps,
): AdministrationService {
  const { db } = deps;

  const requireInvitations = (): InvitationService => {
    if (deps.invitations === undefined) {
      throw new AdministrationError(
        503,
        "INVITATIONS_UNAVAILABLE",
        "Invitations are not configured on this server.",
      );
    }
    return deps.invitations;
  };

  const appointmentSummary = (row: {
    id: string;
    status: PastorAppointmentStatus;
    user: UserWithIdentity | null;
    activatedAt: Date | null;
    endedAt: Date | null;
    endReason: string | null;
    permissions: { permission: string }[];
  }): AppointmentSummary => ({
    id: row.id,
    status: row.status,
    user: row.user === null ? null : userRef(row.user),
    activatedAt: row.activatedAt?.toISOString() ?? null,
    endedAt: row.endedAt?.toISOString() ?? null,
    endReason: row.endReason,
    permissions: assignedKeys(row.permissions),
  });

  const eligibleUserWhere = {
    domain: IdentityDomain.ADMIN,
    status: UserStatus.ACTIVE,
    externalIdentity: { status: ExternalIdentityStatus.ACTIVE },
  } as const;

  return {
    permissionCatalogue: () => PERMISSION_CATALOGUE,
    access: (actor) => adminAccess(db, actor.userId),

    async ownProfile(actor) {
      const user =
        actor.userId === null
          ? null
          : await db.user.findUnique({
              where: { id: actor.userId },
              include: profileInclude,
            });
      if (user === null) {
        return { profile: null, pastorSince: null, contributorSince: null };
      }
      return {
        profile: await staffProfile(db, actor, user),
        pastorSince:
          user.pastorAppointments[0]?.activatedAt?.toISOString() ?? null,
        contributorSince:
          user.contributorships[0]?.createdAt.toISOString() ?? null,
      };
    },

    async setOfficialName(actor, userId, requested) {
      // Refuse callers with neither permission before revealing anything.
      if (!hasPermission(actor, "pastor.appoint")) {
        assertPermission(actor, "contributors.manage");
      }
      refuseSelf(actor, userId);
      const name = validateOfficialName(requested);
      if (!name.ok) {
        throw new AdministrationError(400, "INVALID_NAME", name.message);
      }
      await db.$transaction(async (tx) => {
        // The office first (lock order), so the person cannot change role
        // between the check and the write.
        await lock(tx, LockKeys.pastorOffice);
        await lock(tx, LockKeys.roles(userId));
        const user = await tx.user.findUnique({
          where: { id: userId },
          include: profileInclude,
        });
        const needed = user === null ? null : namePermission(user);
        if (user === null || needed === null) {
          throw new AdministrationError(
            404,
            "NOT_FOUND",
            "No current Pastor or Contributor has this account.",
          );
        }
        assertPermission(actor, needed);
        if (user.superAdminGrant !== null) {
          throw new AdministrationError(
            409,
            "NAME_FROM_SIGN_IN",
            "A platform administrator's name comes from their sign-in account.",
          );
        }
        const { firstName, lastName } = name.value;
        if (
          user.officialFirstName === firstName &&
          user.officialLastName === lastName
        ) {
          return;
        }
        await tx.user.update({
          where: { id: userId },
          data: { officialFirstName: firstName, officialLastName: lastName },
        });
        // That it changed, never the names themselves.
        await recordAudit(tx, staffAudit(actor), {
          action: "account.name_changed",
          targetType: "user",
          targetId: userId,
        });
      });
    },

    async pastorOverview(actor) {
      assertPermission(actor, "pastor.appoint");
      const appointmentInclude = {
        user: { include: userInclude },
        permissions: true,
      } as const;
      const [active, pending, history] = await Promise.all([
        db.pastorAppointment.findUnique({
          where: { officeSlot: PastorOfficeSlot.ACTIVE },
          include: appointmentInclude,
        }),
        db.invitation.findFirst({
          where: {
            purpose: InvitationPurpose.PASTOR,
            status: { in: OUTSTANDING_INVITATION },
          },
        }),
        db.pastorAppointment.findMany({
          where: {
            status: {
              in: [
                PastorAppointmentStatus.ENDED,
                PastorAppointmentStatus.CANCELLED,
              ],
            },
          },
          include: appointmentInclude,
          orderBy: { createdAt: "desc" },
          take: 20,
        }),
      ]);
      const [candidates, activeUser] = await Promise.all([
        db.user.findMany({
          where: {
            ...eligibleUserWhere,
            ...(active?.userId == null ? {} : { id: { not: active.userId } }),
          },
          include: userInclude,
          orderBy: { createdAt: "asc" },
        }),
        active?.userId == null
          ? null
          : db.user.findUnique({
              where: { id: active.userId },
              include: profileInclude,
            }),
      ]);
      return {
        active: active === null ? null : appointmentSummary(active),
        activeProfile:
          activeUser === null
            ? null
            : await staffProfile(db, actor, activeUser),
        pendingInvitation: pending === null ? null : invitationSummary(pending),
        history: history.map(appointmentSummary),
        candidates: candidates.map(userRef),
      };
    },

    async invitePastor(actor, { firstName, lastName, email, replaceActive }) {
      assertPermission(actor, "pastor.appoint");
      const invitations = requireInvitations();
      try {
        const result = await invitations.createInvitation({
          purpose: InvitationPurpose.PASTOR,
          email,
          name: { firstName, lastName },
          replaceActivePastor: replaceActive,
          audit: staffAudit(actor),
        });
        return { invitationId: result.invitationId, status: result.status };
      } catch (error) {
        fromInvitationError(error);
      }
    },

    async appointExistingPastor(actor, { userId, replaceActive }) {
      assertPermission(actor, "pastor.appoint");
      refuseSelf(actor, userId);
      const pending = await db.pastorAppointment.findUnique({
        where: { officeSlot: PastorOfficeSlot.PENDING },
      });
      if (pending !== null) {
        throw new AdministrationError(
          409,
          "PENDING_APPOINTMENT_EXISTS",
          "A Pastor invitation is pending. Revoke it before appointing someone directly.",
        );
      }
      try {
        const { appointmentId } = await appointPastor(db, {
          userId,
          replaceActive,
          audit: staffAudit(actor),
        });
        return { appointmentId };
      } catch (error) {
        fromPastorError(error);
      }
    },

    async endPastorAppointment(actor) {
      assertPermission(actor, "pastor.appoint");
      try {
        return await endActivePastorAppointment(db, {
          audit: staffAudit(actor),
        });
      } catch (error) {
        fromPastorError(error);
      }
    },

    async setPastorPermissions(actor, requested) {
      assertPermission(actor, "permissions.manage");
      const desired = validateRequested("PASTOR", requested);
      await db.$transaction(async (tx) => {
        await lock(tx, LockKeys.pastorOffice);
        const active = await findActiveAppointment(tx);
        if (active === null) {
          throw new AdministrationError(
            409,
            "NO_ACTIVE_PASTOR",
            "There is no active Pastor.",
          );
        }
        refuseSelf(actor, active.userId);
        await replaceAssignments(
          tx,
          actor,
          { pastorAppointmentId: active.id },
          desired,
          // ACTIVE appointments always name a user (CHECK).
          { userId: active.userId as string, role: "PASTOR" },
        );
      });
      return { permissions: desired };
    },

    async listUsers(actor) {
      assertPermission(actor, "users.view");
      const users = await db.user.findMany({
        where: { domain: IdentityDomain.ADMIN },
        include: {
          ...userInclude,
          superAdminGrant: true,
          pastorAppointments: {
            where: { status: PastorAppointmentStatus.ACTIVE },
          },
          contributorships: {
            where: { status: { not: ContributorStatus.REMOVED } },
          },
        },
        orderBy: { createdAt: "asc" },
      });
      return {
        users: users.map((user) => {
          const roles: RoleName[] = [];
          if (user.superAdminGrant !== null) roles.push("SUPER_ADMIN");
          if (user.pastorAppointments.length > 0) roles.push("PASTOR");
          const membership = user.contributorships[0];
          if (membership !== undefined) roles.push("CONTRIBUTOR");
          return {
            ...userRef(user),
            accountStatus: accountOf(user),
            roles,
            contributorStatus: membership?.status ?? null,
            contributorMembershipId: membership?.id ?? null,
          };
        }),
      };
    },

    async listSuspendedMembers(actor, { page, pageSize }) {
      assertPermission(actor, "users.manage");
      const where = {
        domain: IdentityDomain.PUBLIC,
        status: UserStatus.SUSPENDED,
      };
      const [total, users] = await Promise.all([
        db.user.count({ where }),
        db.user.findMany({
          where,
          select: { id: true, createdAt: true, ...nameSelect },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
      ]);
      return {
        items: users.map((user) => ({
          userId: user.id,
          name: memberName(user),
          memberSince: user.createdAt.toISOString(),
        })),
        page,
        pageSize,
        total,
      };
    },

    async setUserStatus(actor, userId, status) {
      assertPermission(actor, "users.manage");
      refuseSelf(actor, userId);
      await db.$transaction(async (tx) => {
        await lock(tx, LockKeys.roles(userId));
        const user = await tx.user.findUnique({
          where: { id: userId },
          include: { superAdminGrant: true },
        });
        // Public members too: one account-status mechanism for both domains.
        if (user === null) {
          throw new AdministrationError(404, "NOT_FOUND", "Account not found.");
        }
        // Serialise with that member's own in-flight writes.
        await lock(tx, LockKeys.member(userId));
        if (user.superAdminGrant !== null) {
          // SUPER_ADMIN accounts are managed only from the terminal.
          throw new AdministrationError(
            409,
            "PROTECTED_ACCOUNT",
            "SUPER_ADMIN accounts cannot be changed here.",
          );
        }
        if (user.status === UserStatus.DEACTIVATED) {
          throw new AdministrationError(
            409,
            "ACCOUNT_DEACTIVATED",
            "This account was deleted in Clerk and cannot be changed.",
          );
        }
        const next =
          status === "SUSPENDED" ? UserStatus.SUSPENDED : UserStatus.ACTIVE;
        if (user.status === next) return;
        await tx.user.update({
          where: { id: userId },
          data: { status: next },
        });
        await recordAudit(tx, staffAudit(actor), {
          action:
            next === UserStatus.SUSPENDED
              ? "account.suspended"
              : "account.reactivated",
          targetType: "user",
          targetId: userId,
          metadata: { domain: user.domain },
        });
      });
    },

    async addExistingContributor(actor, userId) {
      assertPermission(actor, "users.manage");
      refuseSelf(actor, userId);
      const result = await db.$transaction((tx) =>
        activateContributorMembership(tx, { userId, audit: staffAudit(actor) }),
      );
      if (result === "ineligible") {
        throw new AdministrationError(
          409,
          "USER_NOT_ELIGIBLE",
          "Only an active privileged account can become a Contributor.",
        );
      }
      if (result === "existing") {
        throw new AdministrationError(
          409,
          "ALREADY_CONTRIBUTOR",
          "This account is already a Contributor.",
        );
      }
      return { result };
    },

    async listContributors(actor) {
      assertPermission(actor, "contributors.view");
      const [memberships, pending] = await Promise.all([
        db.contributorMembership.findMany({
          where: { status: { not: ContributorStatus.REMOVED } },
          include: { user: { include: userInclude }, permissions: true },
          orderBy: { createdAt: "asc" },
        }),
        db.invitation.findMany({
          where: {
            purpose: InvitationPurpose.CONTRIBUTOR,
            status: { in: OUTSTANDING_INVITATION },
          },
          orderBy: { createdAt: "asc" },
        }),
      ]);
      return {
        contributors: memberships.map((m) => ({
          membershipId: m.id,
          user: userRef(m.user),
          officialNameSet: m.user.officialFirstName !== null,
          status: m.status,
          accountStatus: accountOf(m.user),
          permissions: assignedKeys(m.permissions),
        })),
        pendingInvitations: pending.map(invitationSummary),
      };
    },

    async contributorDetail(actor, membershipId) {
      assertPermission(actor, "contributors.view");
      const membership = await db.contributorMembership.findUnique({
        where: { id: membershipId },
        include: { user: { include: profileInclude }, permissions: true },
      });
      if (membership === null) {
        throw new AdministrationError(
          404,
          "NOT_FOUND",
          "Contributor not found.",
        );
      }
      return {
        membershipId: membership.id,
        profile: await staffProfile(db, actor, membership.user),
        status: membership.status,
        contributorSince: membership.createdAt.toISOString(),
        removedAt: membership.removedAt?.toISOString() ?? null,
        permissions: assignedKeys(membership.permissions),
        isSelf: membership.userId === actor.userId,
      };
    },

    async inviteContributor(actor, { firstName, lastName, email }) {
      assertPermission(actor, "contributors.invite");
      const invitations = requireInvitations();
      try {
        const result = await invitations.createInvitation({
          // Fixed by the backend: this route can only ever invite Contributors.
          purpose: InvitationPurpose.CONTRIBUTOR,
          email,
          name: { firstName, lastName },
          audit: staffAudit(actor),
        });
        return { invitationId: result.invitationId, status: result.status };
      } catch (error) {
        fromInvitationError(error);
      }
    },

    async revokeInvitation(actor, invitationId) {
      // Refuse callers with neither permission before revealing anything.
      if (
        !hasPermission(actor, "pastor.appoint") &&
        !hasPermission(actor, "contributors.invite")
      ) {
        throw new AuthorizationError("contributors.invite");
      }
      const row = await db.invitation.findUnique({
        where: { id: invitationId },
      });
      if (row === null) {
        throw new AdministrationError(
          404,
          "NOT_FOUND",
          "Invitation not found.",
        );
      }
      assertPermission(
        actor,
        row.purpose === InvitationPurpose.PASTOR
          ? "pastor.appoint"
          : "contributors.invite",
      );
      try {
        return await requireInvitations().revokeInvitation(
          invitationId,
          staffAudit(actor),
        );
      } catch (error) {
        fromInvitationError(error);
      }
    },

    async setContributorStatus(actor, membershipId, status) {
      assertPermission(actor, "contributors.manage");
      await db.$transaction(async (tx) => {
        const found = await tx.contributorMembership.findUnique({
          where: { id: membershipId },
        });
        if (found === null) {
          throw new AdministrationError(
            404,
            "NOT_FOUND",
            "Contributor not found.",
          );
        }
        refuseSelf(actor, found.userId);
        await lock(tx, LockKeys.roles(found.userId));
        const membership = await tx.contributorMembership.findUniqueOrThrow({
          where: { id: membershipId },
        });
        if (membership.status === ContributorStatus.REMOVED) {
          throw new AdministrationError(
            409,
            "CONTRIBUTOR_REMOVED",
            "This Contributor was removed.",
          );
        }
        const next =
          status === "REMOVED"
            ? ContributorStatus.REMOVED
            : status === "SUSPENDED"
              ? ContributorStatus.SUSPENDED
              : ContributorStatus.ACTIVE;
        if (membership.status === next) return;
        await tx.contributorMembership.update({
          where: { id: membershipId },
          data:
            status === "REMOVED"
              ? {
                  status: ContributorStatus.REMOVED,
                  currentUserId: null,
                  removedAt: new Date(),
                }
              : { status: next },
        });
        await recordAudit(tx, staffAudit(actor), {
          action:
            next === ContributorStatus.REMOVED
              ? "contributor.removed"
              : next === ContributorStatus.SUSPENDED
                ? "contributor.suspended"
                : "contributor.reactivated",
          targetType: "user",
          targetId: found.userId,
          metadata: { membershipId },
        });
      });
    },

    async setContributorPermissions(actor, membershipId, requested) {
      assertPermission(actor, "contributors.manage");
      const desired = validateRequested("CONTRIBUTOR", requested);
      await db.$transaction(async (tx) => {
        const found = await tx.contributorMembership.findUnique({
          where: { id: membershipId },
        });
        if (found === null) {
          throw new AdministrationError(
            404,
            "NOT_FOUND",
            "Contributor not found.",
          );
        }
        refuseSelf(actor, found.userId);
        await lock(tx, LockKeys.roles(found.userId));
        const membership = await tx.contributorMembership.findUniqueOrThrow({
          where: { id: membershipId },
        });
        if (membership.status === ContributorStatus.REMOVED) {
          throw new AdministrationError(
            409,
            "CONTRIBUTOR_REMOVED",
            "This Contributor was removed.",
          );
        }
        await replaceAssignments(
          tx,
          actor,
          { contributorMembershipId: membershipId },
          desired,
          { userId: found.userId, role: "CONTRIBUTOR" },
        );
      });
      return { permissions: desired };
    },
  };
}
