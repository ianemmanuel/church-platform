import { UserStatus } from "@repo/db";

export const nameSelect = {
  displayName: true,
  firstName: true,
  status: true,
} as const;

/** How a member is named beside their comment. Never a surname or email. */
export function memberName(user: {
  displayName: string | null;
  firstName: string | null;
  status: UserStatus;
}): string {
  if (user.status === UserStatus.DEACTIVATED) return "Former member";
  return user.displayName ?? user.firstName ?? "Member";
}
