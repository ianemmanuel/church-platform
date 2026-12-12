import type { DatabaseClient, Prisma } from "@repo/db";
import { lock, LockKeys } from "../infrastructure/advisory-locks.js";
import { requireActive, resolveMember, type Member } from "./principal.js";

/**
 * EVERY write to a member's own data goes through here: one transaction that
 * holds the member's lock and re-checks that the account is still active.
 * Account deletion purges under the same lock, so a token that is still valid
 * cannot recreate data for a deleted member.
 */
export function memberWrite<T>(
  db: DatabaseClient,
  member: Member,
  run: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  return db.$transaction(async (tx) => {
    await lock(tx, LockKeys.member(member.userId));
    requireActive(await resolveMember(tx, member));
    return run(tx);
  });
}
