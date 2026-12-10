import type { PermissionKey } from "@repo/types";

/**
 * Which administration sections to SHOW, from the permissions the API
 * reported for this request. Presentation only: every page and action is
 * authorized again by the API, so a hidden link is never the protection.
 */
export interface AdminSection {
  href: "/" | "/pastor" | "/contributors" | "/users";
  label: string;
}

const SECTIONS: readonly (AdminSection & { requires: PermissionKey | null })[] =
  [
    { href: "/", label: "Overview", requires: null },
    { href: "/pastor", label: "Pastor", requires: "pastor.appoint" },
    {
      href: "/contributors",
      label: "Contributors",
      requires: "contributors.view",
    },
    { href: "/users", label: "Accounts", requires: "users.view" },
  ];

export function visibleSections(
  permissions: readonly PermissionKey[],
): AdminSection[] {
  const held = new Set(permissions);
  return SECTIONS.filter(
    (s) => s.requires === null || held.has(s.requires),
  ).map(({ href, label }) => ({ href, label }));
}
