import type { PermissionKey } from "@repo/types";

/**
 * Which administration sections to SHOW, from the permissions the API
 * reported for this request. Presentation only: every page and action is
 * authorized again by the API, so a hidden link is never the protection.
 */
export interface AdminSection {
  href:
    | "/"
    | "/content"
    | "/plans"
    | "/announcements"
    | "/comments"
    | "/analytics"
    | "/pastor"
    | "/contributors"
    | "/users"
    | "/audit";
  label: string;
}

/** `requires`: null (everyone), or ANY of the listed permissions. */
const SECTIONS: readonly (AdminSection & {
  requires: readonly PermissionKey[] | null;
})[] = [
  { href: "/", label: "Overview", requires: null },
  {
    href: "/content",
    label: "Sermons",
    requires: [
      "content.submit",
      "content.edit_own",
      "content.review",
      "content.publish",
    ],
  },
  { href: "/plans", label: "Reading plans", requires: ["plans.manage"] },
  {
    href: "/announcements",
    label: "Announcements",
    requires: ["announcements.manage"],
  },
  { href: "/comments", label: "Comments", requires: ["comments.moderate"] },
  { href: "/analytics", label: "Analytics", requires: ["analytics.view"] },
  { href: "/pastor", label: "Pastor", requires: ["pastor.appoint"] },
  {
    href: "/contributors",
    label: "Contributors",
    requires: ["contributors.view"],
  },
  { href: "/users", label: "Accounts", requires: ["users.view"] },
  { href: "/audit", label: "Audit log", requires: ["audit.view"] },
];

export function visibleSections(
  permissions: readonly PermissionKey[],
): AdminSection[] {
  const held = new Set(permissions);
  return SECTIONS.filter(
    (s) => s.requires === null || s.requires.some((p) => held.has(p)),
  ).map(({ href, label }) => ({ href, label }));
}
