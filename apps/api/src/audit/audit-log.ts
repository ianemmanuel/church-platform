/**
 * Reading the audit log. `audit.view` is a SUPER_ADMIN permission, checked
 * here as well as on the route. There is no write, update or delete here:
 * records are made only by `recordAudit`, inside the action's transaction.
 */
import type { Prisma, DatabaseClient } from "@repo/db";
import type {
  AuditAction,
  AuditEventDto,
  AuditListResponse,
} from "@repo/types";
import {
  assertPermission,
  displayName,
  type Principal,
} from "../authorization/principal.js";

export interface AuditFilters {
  page: number;
  pageSize: number;
  action?: string | undefined;
  actorId?: string | undefined;
  /** Inclusive UTC calendar days, YYYY-MM-DD. */
  from?: string | undefined;
  to?: string | undefined;
}

type Row = Prisma.AuditEventGetPayload<object>;

const startOfDay = (day: string) => new Date(`${day}T00:00:00.000Z`);

function where(filters: AuditFilters): Prisma.AuditEventWhereInput {
  const { action, actorId, from, to } = filters;
  return {
    ...(action === undefined ? {} : { action }),
    ...(actorId === undefined ? {} : { actorUserId: actorId }),
    ...(from === undefined && to === undefined
      ? {}
      : {
          occurredAt: {
            ...(from === undefined ? {} : { gte: startOfDay(from) }),
            ...(to === undefined
              ? {}
              : { lt: new Date(startOfDay(to).getTime() + 86_400_000) }),
          },
        }),
  };
}

export function createAuditLog(db: DatabaseClient) {
  async function userNames(ids: string[]) {
    const users = await db.user.findMany({ where: { id: { in: ids } } });
    return new Map(users.map((u) => [u.id, displayName(u)]));
  }

  /** Current names and titles for a page of targets, one query per kind. */
  async function targetLabels(rows: Row[]) {
    const ids = (type: string) =>
      rows.flatMap((r) =>
        r.targetType === type && r.targetId !== null ? [r.targetId] : [],
      );
    const [users, sermons, plans, announcements, invitations] =
      await Promise.all([
        userNames(ids("user")),
        db.message.findMany({
          where: { id: { in: ids("sermon") } },
          select: { id: true, title: true },
        }),
        db.readingPlan.findMany({
          where: { id: { in: ids("reading_plan") } },
          select: { id: true, title: true },
        }),
        db.announcement.findMany({
          where: { id: { in: ids("announcement") } },
          select: { id: true, title: true },
        }),
        db.invitation.findMany({
          where: { id: { in: ids("invitation") } },
          select: { id: true, email: true },
        }),
      ]);
    const labels = new Map<string, string | null>(users);
    for (const row of [...sermons, ...plans, ...announcements]) {
      labels.set(row.id, row.title);
    }
    for (const row of invitations) labels.set(row.id, row.email);
    return labels;
  }

  return {
    async list(
      actor: Principal,
      filters: AuditFilters,
    ): Promise<AuditListResponse> {
      assertPermission(actor, "audit.view");
      const condition = where(filters);
      const [total, rows, actions, actorRows] = await Promise.all([
        db.auditEvent.count({ where: condition }),
        db.auditEvent.findMany({
          where: condition,
          orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
          skip: (filters.page - 1) * filters.pageSize,
          take: filters.pageSize,
        }),
        db.auditEvent.groupBy({ by: ["action"], orderBy: { action: "asc" } }),
        db.auditEvent.groupBy({
          by: ["actorUserId"],
          where: { actorUserId: { not: null } },
          orderBy: { actorUserId: "asc" },
        }),
      ]);
      const actorIds = actorRows.flatMap((r) => r.actorUserId ?? []);
      const [actors, labels] = await Promise.all([
        userNames(actorIds),
        targetLabels(rows),
      ]);
      const items: AuditEventDto[] = rows.map((row) => ({
        id: row.id,
        occurredAt: row.occurredAt.toISOString(),
        source: row.source,
        action: row.action as AuditAction,
        actor:
          row.actorUserId === null
            ? null
            : {
                userId: row.actorUserId,
                name: actors.get(row.actorUserId) ?? null,
              },
        target: {
          type: row.targetType as AuditEventDto["target"]["type"],
          id: row.targetId,
          label:
            row.targetId === null ? null : (labels.get(row.targetId) ?? null),
        },
        metadata: row.metadata as Record<string, unknown>,
        requestId: row.requestId,
      }));
      return {
        items,
        page: filters.page,
        pageSize: filters.pageSize,
        total,
        actions: actions.map((a) => a.action as AuditAction),
        actors: actorIds.map((userId) => ({
          userId,
          name: actors.get(userId) ?? null,
        })),
      };
    },
  };
}
