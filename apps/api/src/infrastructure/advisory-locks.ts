import type { Prisma } from "@repo/db";

/**
 * Transaction-scoped PostgreSQL advisory locks (released at commit/rollback).
 *
 * Lock ORDER, to rule out deadlocks:
 *   identity → invitation → pastor office → roles(user) → super-admin.
 * Code holding a later lock never takes an earlier one.
 *
 * Member data (notes, plan progress, comments) is serialised per member:
 *   identity → roles(user) → member(user).
 * Member writes take only the member lock; account deletion takes identity then
 * member, so a write and the deletion purge can never interleave.
 *
 * Content has its own, separate order (never combined with the above):
 *   message → media.
 * Media code that does not hold a message lock (finalization, cleanup) takes
 * only the media lock, so the two orders cannot deadlock.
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
  /** One public member's own data. */
  member: (userId: string) => `member\n${userId}`,
  /** One reading plan's definition and publication state. */
  plan: (planId: string) => `plan\n${planId}`,
  /** One announcement's definition and publication state. */
  announcement: (id: string) => `announcement\n${id}`,
  /** One comment's moderation state and reports. */
  comment: (commentId: string) => `comment\n${commentId}`,
  /** One message's workflow state and working copy. */
  message: (messageId: string) => `message\n${messageId}`,
  /** One media upload's lifecycle state. */
  media: (mediaId: string) => `media\n${mediaId}`,
} as const;

export async function lock(
  tx: Prisma.TransactionClient,
  key: string,
): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
}
