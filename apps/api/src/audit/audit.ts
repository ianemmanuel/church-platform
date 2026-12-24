/**
 * The audit writer (docs/authorization.md, "Audit log").
 *
 * `recordAudit` takes the caller's TRANSACTION, so a record commits with the
 * action it describes or not at all, and an action whose record cannot be
 * written fails. There is deliberately no update or delete.
 *
 * Metadata holds ids, states and permission keys only: never secrets,
 * invitation links, addresses, names, note or comment text.
 */
import { userInfo } from "node:os";
import { AuditSource, type Prisma } from "@repo/db";
import type { AuditAction, AuditTargetType } from "@repo/types";
import { currentRequestId } from "../infrastructure/request-context.js";

/** Who is acting, decided by the server, never by client input. */
export interface AuditContext {
  source: AuditSource;
  /** Null when no application identity is performing the action. */
  actorUserId: string | null;
  /** The terminal command, for CLI actions. */
  command?: string | undefined;
  /** The operating-system account that ran the command. */
  operator?: string | undefined;
}

/** A signed-in staff member acting through the admin app. */
export function staffAudit(actor: { userId: string | null }): AuditContext {
  // Every permission holder is a synchronised user; anything else fails closed.
  if (actor.userId === null) throw new Error("Staff action without a user.");
  return { source: AuditSource.ADMIN_APP, actorUserId: actor.userId };
}

export const webhookAudit: AuditContext = {
  source: AuditSource.CLERK_WEBHOOK,
  actorUserId: null,
};

/** A terminal command: no application identity is known, so none is claimed. */
export const cliAudit = (command: string): AuditContext => ({
  source: AuditSource.CLI,
  actorUserId: null,
  command,
  operator: operatorName(),
});

function operatorName(): string | undefined {
  try {
    return userInfo().username;
  } catch {
    return undefined;
  }
}

export interface AuditEntry {
  action: AuditAction;
  targetType: AuditTargetType;
  targetId: string | null;
  metadata?: Record<string, string | number | boolean | string[] | null>;
}

export async function recordAudit(
  tx: Prisma.TransactionClient,
  context: AuditContext,
  entry: AuditEntry,
): Promise<void> {
  await tx.auditEvent.create({
    data: {
      source: context.source,
      actorUserId: context.actorUserId,
      action: entry.action,
      targetType: entry.targetType,
      targetId: entry.targetId,
      metadata: {
        ...entry.metadata,
        ...(context.command === undefined ? {} : { command: context.command }),
        ...(context.operator === undefined
          ? {}
          : { operatingSystemUser: context.operator }),
      },
      requestId: currentRequestId(),
    },
  });
}
