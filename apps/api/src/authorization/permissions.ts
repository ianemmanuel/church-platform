/**
 * The permission catalogue and the effective-permission rules: the single
 * source of truth for what each permission means and which pool it is in.
 *
 * Roles are permission POOLS, not access decisions:
 *   - SUPER_ADMIN: every registered permission, always. Nothing is assigned;
 *     adding a permission here makes it available to SUPER_ADMIN at once.
 *   - PASTOR (the ACTIVE appointment): only permissions individually
 *     assigned to that appointment, from the PASTOR and CONTRIBUTOR pools.
 *   - CONTRIBUTOR (an ACTIVE membership): only permissions individually
 *     assigned to that membership, from the CONTRIBUTOR pool.
 * Assignments outside a grant's pools are ignored here, refused by the
 * services and rejected by CHECK constraints in PostgreSQL (migration
 * 20261210300000; a test compares that SQL with this catalogue).
 *
 * Route middleware and services check PERMISSIONS, never role names.
 */
import type {
  PermissionDefinition,
  PermissionKey,
  PermissionPool,
  RoleName,
} from "@repo/types";

export type { PermissionKey, PermissionPool, RoleName };

const definitions = {
  // ---- CONTRIBUTOR pool (editorial work: see docs/content.md) ------------
  "content.submit": {
    pool: "CONTRIBUTOR",
    description: "Create drafts and submit them for the Pastor's review.",
  },
  "content.edit_own": {
    pool: "CONTRIBUTOR",
    description: "Edit drafts they created themselves.",
  },
  "content.edit_assigned": {
    pool: "CONTRIBUTOR",
    description:
      "Edit content explicitly assigned to them. Never all content: it needs a per-item assignment, which does not exist yet, so this grants nothing today.",
  },
  // ---- PASTOR pool --------------------------------------------------------
  "content.review": {
    pool: "PASTOR",
    description:
      "Review submitted content: request changes, approve or reject (review and approval are one permission).",
  },
  "content.publish": {
    pool: "PASTOR",
    description:
      "Publish approved content to the public site, or unpublish it.",
  },
  "contributors.view": {
    pool: "PASTOR",
    description:
      "See Contributors, their status and permissions, and pending Contributor invitations.",
  },
  "contributors.invite": {
    pool: "PASTOR",
    description:
      "Invite Contributors and revoke pending Contributor invitations.",
  },
  "contributors.manage": {
    pool: "PASTOR",
    description:
      "Suspend, reactivate or remove Contributors and assign their permissions (Contributor pool only, and only permissions the manager holds).",
  },
  "plans.manage": {
    pool: "PASTOR",
    description:
      "Create, edit, publish, unpublish and archive Bible reading plans.",
  },
  "announcements.manage": {
    pool: "PASTOR",
    description: "Create, edit, publish and archive church announcements.",
  },
  "comments.moderate": {
    pool: "PASTOR",
    description:
      "Review reported comments, hide, restore or remove them, and restrict members from commenting.",
  },
  "analytics.view": {
    pool: "PASTOR",
    description:
      "See aggregate engagement figures. Never individual reading histories.",
  },
  // ---- SUPER_ADMIN pool (never assignable) ---------------------------------
  "pastor.appoint": {
    pool: "SUPER_ADMIN",
    description:
      "Invite, appoint, replace and end the Pastor; revoke Pastor invitations.",
  },
  "users.view": {
    pool: "SUPER_ADMIN",
    description: "See all privileged accounts, their status and roles.",
  },
  "users.manage": {
    pool: "SUPER_ADMIN",
    description:
      "Suspend or reactivate privileged accounts and public members, and make an existing privileged account a Contributor. Never creates SUPER_ADMIN.",
  },
  "permissions.manage": {
    pool: "SUPER_ADMIN",
    description: "Assign the active Pastor's individual permissions.",
  },
} as const satisfies Record<
  PermissionKey,
  { pool: PermissionPool; description: string }
>;

export const PERMISSION_CATALOGUE: readonly PermissionDefinition[] =
  Object.entries(definitions).map(([key, value]) => ({
    key: key as PermissionKey,
    pool: value.pool,
    description: value.description,
  }));

export const ALL_PERMISSIONS: readonly PermissionKey[] =
  PERMISSION_CATALOGUE.map((p) => p.key);

const KNOWN = new Set<string>(ALL_PERMISSIONS);
export const isPermissionKey = (value: unknown): value is PermissionKey =>
  typeof value === "string" && KNOWN.has(value);

export const poolOf = (permission: PermissionKey): PermissionPool =>
  definitions[permission].pool;

export const permissionsInPool = (pool: PermissionPool): PermissionKey[] =>
  ALL_PERMISSIONS.filter((key) => poolOf(key) === pool);

/** Which pools a grant may receive individual permissions from. */
export const ASSIGNABLE_POOLS = {
  PASTOR: ["PASTOR", "CONTRIBUTOR"],
  CONTRIBUTOR: ["CONTRIBUTOR"],
} as const satisfies Record<
  Exclude<RoleName, "SUPER_ADMIN">,
  readonly PermissionPool[]
>;

export type AssignableRole = keyof typeof ASSIGNABLE_POOLS;

export const isAssignableTo = (
  role: AssignableRole,
  permission: PermissionKey,
): boolean =>
  (ASSIGNABLE_POOLS[role] as readonly PermissionPool[]).includes(
    poolOf(permission),
  );

/** Inputs, all loaded by the backend from its own records. */
export interface AuthorityFacts {
  /** User ACTIVE, identity ACTIVE (not banned/deleted), ADMIN domain. */
  accountActive: boolean;
  superAdmin: boolean;
  /** Assignments of the user's ACTIVE Pastor appointment; null: not Pastor. */
  pastorAssignments: readonly string[] | null;
  /** Assignments of the user's ACTIVE Contributor membership; null: none. */
  contributorAssignments: readonly string[] | null;
}

export interface EffectiveAuthority {
  roles: RoleName[];
  permissions: ReadonlySet<PermissionKey>;
}

const NO_AUTHORITY: EffectiveAuthority = {
  roles: [],
  permissions: new Set(),
};

/** The effective roles and permissions. Pure; see the module comment. */
export function computeEffectiveAuthority(
  facts: AuthorityFacts,
): EffectiveAuthority {
  if (!facts.accountActive) return NO_AUTHORITY;
  const roles: RoleName[] = [];
  const permissions = new Set<PermissionKey>();
  const grant = (role: AssignableRole, assigned: readonly string[]) => {
    roles.push(role);
    for (const key of assigned) {
      if (isPermissionKey(key) && isAssignableTo(role, key))
        permissions.add(key);
    }
  };
  if (facts.superAdmin) {
    roles.push("SUPER_ADMIN");
    for (const key of ALL_PERMISSIONS) permissions.add(key);
  }
  if (facts.pastorAssignments !== null)
    grant("PASTOR", facts.pastorAssignments);
  if (facts.contributorAssignments !== null)
    grant("CONTRIBUTOR", facts.contributorAssignments);
  return { roles, permissions };
}
