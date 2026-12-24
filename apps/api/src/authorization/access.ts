/**
 * Is this privileged identity one the platform provisioned? Every sign-up in
 * the privileged Clerk application is synchronised, invited or not, so having
 * an account proves nothing. This grants no permission: every administration
 * route still checks its own.
 */
import {
  ContributorStatus,
  InvitationStatus,
  PastorAppointmentStatus,
  type DatabaseClient,
} from "@repo/db";
import type { AdminAccess } from "@repo/types";

export async function adminAccess(
  db: DatabaseClient,
  userId: string | null,
): Promise<AdminAccess> {
  // The webhook has not created the account yet.
  if (userId === null) return "SETTING_UP";
  const user = await db.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      superAdminGrant: { select: { userId: true } },
      pastorAppointments: {
        where: { status: PastorAppointmentStatus.ACTIVE },
        select: { id: true },
      },
      // A suspended contributor is still one: they are told so inside.
      contributorships: {
        where: {
          status: {
            in: [ContributorStatus.ACTIVE, ContributorStatus.SUSPENDED],
          },
        },
        select: { id: true },
      },
      externalIdentity: {
        select: {
          invitationClaims: {
            where: {
              status: {
                in: [InvitationStatus.SENDING, InvitationStatus.PENDING],
              },
            },
            select: { id: true },
          },
        },
      },
    },
  });
  if (
    user.superAdminGrant !== null ||
    user.pastorAppointments.length > 0 ||
    user.contributorships.length > 0
  ) {
    return "GRANTED";
  }
  return (user.externalIdentity?.invitationClaims.length ?? 0) > 0
    ? "SETTING_UP"
    : "NONE";
}
