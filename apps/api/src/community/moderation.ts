/** Staff moderation (`comments.moderate`, checked here and on the route). */
import { recordAudit, staffAudit } from "../audit/audit.js";
import { COMMENT_LIMITS, isModerationAction } from "@repo/content";
import {
  CommentStatus,
  IdentityDomain,
  type DatabaseClient,
  type Prisma,
} from "@repo/db";
import type {
  ModerationListResponse,
  ModerationView,
  RestrictionListResponse,
} from "@repo/types";
import {
  assertPermission,
  type Principal,
} from "../authorization/principal.js";
import { AppError, NotFoundError } from "../http/errors.js";
import { lock, LockKeys } from "../infrastructure/advisory-locks.js";
import { textField } from "../infrastructure/input.js";
import { memberName, nameSelect } from "./names.js";

const views: Record<ModerationView, Prisma.CommentWhereInput> = {
  reported: { reports: { some: { resolvedAt: null } } },
  hidden: { status: CommentStatus.HIDDEN },
  all: {},
};

const changes = {
  hide: {
    from: [CommentStatus.VISIBLE],
    data: { status: CommentStatus.HIDDEN },
  },
  restore: {
    from: [CommentStatus.HIDDEN],
    data: { status: CommentStatus.VISIBLE },
  },
  remove: {
    from: [CommentStatus.VISIBLE, CommentStatus.HIDDEN],
    data: { status: CommentStatus.REMOVED, body: "" },
  },
};

const MODERATION_EVENT = {
  hide: "comment.hidden",
  restore: "comment.restored",
  remove: "comment.removed",
  dismiss: "comment.reports_dismissed",
} as const;

export function createModerationService(db: DatabaseClient) {
  return {
    async queue(
      actor: Principal,
      params: { view: ModerationView; page: number; pageSize: number },
    ): Promise<ModerationListResponse> {
      assertPermission(actor, "comments.moderate");
      const where = views[params.view];
      const page = {
        skip: (params.page - 1) * params.pageSize,
        take: params.pageSize,
      };
      // Reported comments are queued by their newest open report, so a fresh
      // report on an old comment is not buried under newer comments.
      const queued =
        params.view === "reported"
          ? (
              await db.commentReport.groupBy({
                by: ["commentId"],
                where: { resolvedAt: null },
                _max: { createdAt: true },
                orderBy: [
                  { _max: { createdAt: "desc" } },
                  { commentId: "desc" },
                ],
                ...page,
              })
            ).map((group) => group.commentId)
          : null;
      const [total, found] = await Promise.all([
        db.comment.count({ where }),
        db.comment.findMany({
          where: queued === null ? where : { id: { in: queued } },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          ...(queued === null ? page : {}),
          include: {
            author: {
              select: {
                ...nameSelect,
                id: true,
                commentRestrictions: {
                  where: { activeUserId: { not: null } },
                  select: { id: true },
                },
              },
            },
            message: {
              select: { slug: true, liveRevision: { select: { title: true } } },
            },
            reports: {
              where: { resolvedAt: null },
              select: { reason: true },
              orderBy: { createdAt: "asc" },
            },
          },
        }),
      ]);
      const rows =
        queued === null
          ? found
          : found.toSorted(
              (a, b) => queued.indexOf(a.id) - queued.indexOf(b.id),
            );
      return {
        items: rows.map((row) => ({
          id: row.publicId,
          body: row.body,
          status: row.status,
          isReply: row.parentId !== null,
          createdAt: row.createdAt.toISOString(),
          sermon: {
            slug: row.message.slug,
            title: row.message.liveRevision?.title ?? "Unpublished sermon",
          },
          author: {
            userId: row.author.id,
            name: memberName(row.author),
            restricted: row.author.commentRestrictions.length > 0,
          },
          openReports: row.reports.length,
          reasons: row.reports.flatMap((r) => r.reason ?? []).slice(0, 10),
        })),
        page: params.page,
        pageSize: params.pageSize,
        total,
      };
    },

    /** Every action also closes the comment's open reports. */
    async act(
      actor: Principal,
      publicId: string,
      action: string,
    ): Promise<void> {
      assertPermission(actor, "comments.moderate");
      if (!isModerationAction(action)) throw new NotFoundError();
      await db.$transaction(async (tx) => {
        const comment = await tx.comment.findUnique({
          where: { publicId },
          select: { id: true },
        });
        if (comment === null) throw new NotFoundError();
        await lock(tx, LockKeys.comment(comment.id));
        if (action !== "dismiss") {
          const change = changes[action];
          const { count } = await tx.comment.updateMany({
            where: { id: comment.id, status: { in: change.from } },
            data: {
              ...change.data,
              moderatedById: actor.userId,
              moderatedAt: new Date(),
            },
          });
          if (count === 0) {
            throw new AppError(
              409,
              "INVALID_TRANSITION",
              "This comment has already been changed.",
            );
          }
        }
        await tx.commentReport.updateMany({
          where: { commentId: comment.id, resolvedAt: null },
          data: { resolvedAt: new Date(), resolvedById: actor.userId },
        });
        await recordAudit(tx, staffAudit(actor), {
          action: MODERATION_EVENT[action],
          targetType: "comment",
          targetId: comment.id,
        });
      });
    },

    async restrictions(actor: Principal): Promise<RestrictionListResponse> {
      assertPermission(actor, "comments.moderate");
      const rows = await db.commentRestriction.findMany({
        where: { activeUserId: { not: null } },
        orderBy: { createdAt: "desc" },
        include: { user: { select: nameSelect } },
      });
      return {
        items: rows.map((row) => ({
          userId: row.userId,
          name: memberName(row.user),
          reason: row.reason,
          createdAt: row.createdAt.toISOString(),
        })),
      };
    },

    /** Stops a member commenting. Repeating it changes nothing. */
    async restrict(
      actor: Principal,
      userId: string,
      input: { reason?: unknown },
    ): Promise<void> {
      assertPermission(actor, "comments.moderate");
      const reason =
        input.reason === undefined
          ? null
          : textField(input.reason, "reason", {
              max: COMMENT_LIMITS.reason,
            }) || null;
      await db.$transaction(async (tx) => {
        // The same lock as the member's own writes: no comment slips past.
        await lock(tx, LockKeys.member(userId));
        const user = await tx.user.findUnique({
          where: { id: userId },
          select: { domain: true },
        });
        if (user?.domain !== IdentityDomain.PUBLIC) throw new NotFoundError();
        const { count } = await tx.commentRestriction.createMany({
          data: [
            {
              userId,
              activeUserId: userId,
              reason,
              createdById: actor.userId,
            },
          ],
          skipDuplicates: true,
        });
        if (count === 0) return;
        // The reason is free text and stays with the restriction, not here.
        await recordAudit(tx, staffAudit(actor), {
          action: "member.restricted",
          targetType: "user",
          targetId: userId,
        });
      });
    },

    async lift(actor: Principal, userId: string): Promise<void> {
      assertPermission(actor, "comments.moderate");
      await db.$transaction(async (tx) => {
        const { count } = await tx.commentRestriction.updateMany({
          where: { activeUserId: userId },
          data: {
            activeUserId: null,
            liftedById: actor.userId,
            liftedAt: new Date(),
          },
        });
        if (count === 0) return;
        await recordAudit(tx, staffAudit(actor), {
          action: "member.restriction_lifted",
          targetType: "user",
          targetId: userId,
        });
      });
    },
  };
}

export type ModerationService = ReturnType<typeof createModerationService>;
