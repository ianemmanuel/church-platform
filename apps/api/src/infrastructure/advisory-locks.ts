import type { Prisma } from "@repo/db";

/**
 * Transaction-scoped PostgreSQL advisory locks (released at commit/rollback).
 *
 * Lock ORDER, to rule out deadlocks:
 *   identity → invitation → pastor office → roles(user) → super-admin.
 * Code holding a later lock never takes an earlier one.
 */
export const LockKeys = {
  identity: (issuer: string, subject: string) => `${issuer}\n${subject}`,
  invitation: (invitationId: string) => `invitation\n${invitationId}`,
  pastorOffice: "pastor-office",
  /** A user's role grants (Contributor membership, permission changes). */
  roles: (userId: string) => `roles
${userId}`,
  /** SUPER_ADMIN grants (terminal command only). */
  superAdmin: "super-admin",
} as const;

export async function lock(
  tx: Prisma.TransactionClient,
  key: string,
): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
}
