import { publicName } from "@repo/content";
import { UserStatus } from "@repo/db";

export const nameSelect = {
  displayName: true,
  firstName: true,
  status: true,
} as const;

/**
 * How a member is named beside their comment. Never a surname or email, and
 * never a name the display-name rules refuse, whichever source it came from.
 */
export function memberName(user: {
  displayName: string | null;
  firstName: string | null;
  status: UserStatus;
}): string {
  if (user.status === UserStatus.DEACTIVATED) return "Former member";
  return publicName(user.displayName) ?? publicName(user.firstName) ?? "Member";
}
