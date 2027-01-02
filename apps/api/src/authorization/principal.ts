/**
 * Resolves a VERIFIED privileged identity (issuer + subject from the token
 * the privileged verifier accepted) into a Principal: the internal user and
 * the authority computed from the database for this request.
 *
 * Request-scoped, no cache: every request reloads the facts, so a revoked
 * permission, an ended Pastor appointment, a suspension or a Clerk ban/
 * deletion (once its webhook is processed) takes effect on the next request.
 * Nothing from Clerk metadata, the token's custom claims or the client is
 * consulted.
 */
import {
  ContributorStatus,
  ExternalIdentityStatus,
  IdentityDomain,
  PastorAppointmentStatus,
  UserStatus,
  type DatabaseClient,
  type Prisma,
} from "@repo/db";
import type { AccountStatus } from "@repo/types";
import {
  computeEffectiveAuthority,
  type PermissionKey,
  type RoleName,
} from "./permissions.js";

export interface Principal {
  issuer: string;
  subject: string;
  /** Null until webhook sync has created the account. */
  userId: string | null;
  name: string | null;
  accountStatus: AccountStatus;
  roles: readonly RoleName[];
  permissions: ReadonlySet<PermissionKey>;
  /** The ACTIVE appointment, when the caller is the Pastor. */
  pastorAppointmentId: string | null;
  /** The current (ACTIVE or SUSPENDED) membership, if any. */
  contributorMembershipId: string | null;
  contributorStatus: "ACTIVE" | "SUSPENDED" | null;
}

export class AuthorizationError extends Error {
  constructor(readonly permission: PermissionKey | "self") {
    super(`Not authorized: ${permission}`);
    this.name = "AuthorizationError";
  }
}

/** Service-layer check: throws unless the principal holds the permission. */
export function assertPermission(
  principal: Principal,
  permission: PermissionKey,
): asserts principal is Principal & { userId: string } {
  if (principal.userId === null || !principal.permissions.has(permission)) {
    throw new AuthorizationError(permission);
  }
}

export const hasPermission = (
  principal: Principal,
  permission: PermissionKey,
): boolean => principal.permissions.has(permission);

type Db = DatabaseClient | Prisma.TransactionClient;

export const fullName = (user: {
  firstName: string | null;
  lastName: string | null;
}): string | null =>
  [user.firstName, user.lastName].filter(Boolean).join(" ") || null;

/**
 * How a privileged account is named everywhere, including as the author of
 * published sermons: the official name the church set, else the name from the
 * sign-in account (always the case for platform administrators).
 */
export const displayName = (user: {
  officialFirstName: string | null;
  officialLastName: string | null;
  displayName: string | null;
  firstName: string | null;
  lastName: string | null;
}): string | null =>
  fullName({
    firstName: user.officialFirstName,
    lastName: user.officialLastName,
  }) ??
  user.displayName ??
  fullName(user);

export function accountStatusOf(
  identity: { status: ExternalIdentityStatus },
  user: { status: UserStatus },
): AccountStatus {
  if (identity.status === ExternalIdentityStatus.DELETED) return "DELETED";
  if (identity.status === ExternalIdentityStatus.BANNED) return "BANNED";
  if (user.status === UserStatus.DEACTIVATED) return "DEACTIVATED";
  if (user.status === UserStatus.SUSPENDED) return "SUSPENDED";
  return "ACTIVE";
}

export async function resolvePrincipal(
  db: Db,
  identity: { issuer: string; subject: string },
): Promise<Principal> {
  const row = await db.externalIdentity.findUnique({
    where: {
      issuer_subject: { issuer: identity.issuer, subject: identity.subject },
    },
    include: {
      user: {
        include: {
          superAdminGrant: true,
          pastorAppointments: {
            where: { status: PastorAppointmentStatus.ACTIVE },
            include: { permissions: true },
          },
          contributorships: {
            where: {
              status: {
                in: [ContributorStatus.ACTIVE, ContributorStatus.SUSPENDED],
              },
            },
            include: { permissions: true },
          },
        },
      },
    },
  });

  if (row?.domain !== IdentityDomain.ADMIN) {
    // Not synchronised yet (webhooks are eventually consistent), or not a
    // privileged identity at all: no authority.
    return {
      ...identity,
      userId: null,
      name: null,
      accountStatus: "NOT_SYNCED",
      roles: [],
      permissions: new Set(),
      pastorAppointmentId: null,
      contributorMembershipId: null,
      contributorStatus: null,
    };
  }

  const { user } = row;
  const accountStatus = accountStatusOf(row, user);
  const appointment = user.pastorAppointments[0] ?? null;
  const membership = user.contributorships[0] ?? null;
  const authority = computeEffectiveAuthority({
    accountActive: accountStatus === "ACTIVE",
    superAdmin: user.superAdminGrant !== null,
    pastorAssignments:
      appointment === null
        ? null
        : appointment.permissions.map((p) => p.permission),
    contributorAssignments:
      membership?.status === ContributorStatus.ACTIVE
        ? membership.permissions.map((p) => p.permission)
        : null,
  });
  return {
    ...identity,
    userId: user.id,
    name: displayName(user),
    accountStatus,
    roles: authority.roles,
    permissions: authority.permissions,
    pastorAppointmentId: appointment?.id ?? null,
    contributorMembershipId: membership?.id ?? null,
    contributorStatus:
      membership === null
        ? null
        : membership.status === ContributorStatus.ACTIVE
          ? "ACTIVE"
          : "SUSPENDED",
  };
}
