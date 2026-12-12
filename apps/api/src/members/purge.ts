import type { Prisma } from "@repo/db";
import { lock, LockKeys } from "../infrastructure/advisory-locks.js";

/**
 * Runs inside the `user.deleted` webhook transaction for a PUBLIC account.
 *
 * Private data is deleted outright. Community comments stay (their author is
 * shown as "Former member"), so the user row remains but loses its names.
 * Aggregate engagement counters hold nothing about any member.
 */
export async function purgeMemberData(
  tx: Prisma.TransactionClient,
  userId: string,
): Promise<void> {
  await lock(tx, LockKeys.member(userId));
  await tx.user.update({
    where: { id: userId },
    data: { firstName: null, lastName: null, displayName: null },
  });
}
