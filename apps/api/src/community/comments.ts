/**
 * Sermon comments for visitors and members. Comments appear immediately and
 * are moderated afterwards. Hidden, removed and deleted text is never sent.
 * Only public identifiers leave this module.
 */
import { COMMENT_LIMITS, hasVisibleText } from "@repo/content";
import { CommentStatus, type DatabaseClient, type Prisma } from "@repo/db";
import type {
  MyCommentsResponse,
  PublicComment,
  PublicCommentListResponse,
} from "@repo/types";
import { AppError, NotFoundError } from "../http/errors.js";
import { lock, LockKeys } from "../infrastructure/advisory-locks.js";
import { invalidField, textField } from "../infrastructure/input.js";
import type { Member } from "../members/principal.js";
import { memberWrite } from "../members/write.js";
import { memberName, nameSelect } from "./names.js";

type Tx = Prisma.TransactionClient;

const MINUTE = 60_000;
const editableUntil = (createdAt: Date) =>
  new Date(createdAt.getTime() + COMMENT_LIMITS.editWindowMinutes * MINUTE);

function commentBody(value: unknown): string {
  const body = textField(value, "body", { min: 1, max: COMMENT_LIMITS.body });
  if (!hasVisibleText(body)) {
    throw invalidField("body", "A comment needs some visible text.");
  }
  return body;
}

type Row = Prisma.CommentGetPayload<{
  include: { author: { select: typeof nameSelect } };
}>;

function dto(row: Row, replies: PublicComment[]): PublicComment {
  const shown = row.status === CommentStatus.VISIBLE;
  return {
    id: row.publicId,
    // A placeholder reveals neither the text nor who wrote it.
    body: shown ? row.body : null,
    author: shown ? memberName(row.author) : null,
    createdAt: row.createdAt.toISOString(),
    edited: shown && row.editedAt !== null,
    replies,
  };
}

async function liveSermon(tx: Tx | DatabaseClient, slug: string) {
  const sermon = await tx.message.findFirst({
    where: { slug, liveRevisionId: { not: null } },
    select: { id: true },
  });
  if (sermon === null) throw new NotFoundError();
  return sermon;
}

async function isRestricted(tx: Tx | DatabaseClient, member: Member) {
  const active = await tx.commentRestriction.findUnique({
    where: { activeUserId: member.userId },
    select: { id: true },
  });
  return active !== null;
}

async function assertMayComment(tx: Tx, member: Member): Promise<void> {
  if (await isRestricted(tx, member)) {
    throw new AppError(
      403,
      "COMMENTING_RESTRICTED",
      "Commenting is turned off for your account.",
    );
  }
}

export function createCommentService(db: DatabaseClient) {
  /** A comment anyone may currently read, on a published sermon. */
  async function visible(tx: Tx, publicId: string) {
    const comment = await tx.comment.findFirst({
      where: {
        publicId,
        status: CommentStatus.VISIBLE,
        message: { liveRevisionId: { not: null } },
      },
      select: { id: true, authorId: true, createdAt: true, editedAt: true },
    });
    if (comment === null) throw new NotFoundError();
    return comment;
  }

  return {
    async publicList(
      slug: string,
      params: { page: number; pageSize: number },
    ): Promise<PublicCommentListResponse> {
      const sermon = await liveSermon(db, slug);
      const where: Prisma.CommentWhereInput = {
        messageId: sermon.id,
        parentId: null,
        OR: [
          { status: CommentStatus.VISIBLE },
          { replies: { some: { status: CommentStatus.VISIBLE } } },
        ],
      };
      const [total, rows] = await Promise.all([
        db.comment.count({ where }),
        db.comment.findMany({
          where,
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          skip: (params.page - 1) * params.pageSize,
          take: params.pageSize,
          include: {
            author: { select: nameSelect },
            replies: {
              where: { status: CommentStatus.VISIBLE },
              orderBy: [{ createdAt: "asc" }, { id: "asc" }],
              // create() never lets a thread grow past this.
              take: COMMENT_LIMITS.replies,
              include: { author: { select: nameSelect } },
            },
          },
        }),
      ]);
      return {
        items: rows.map((row) =>
          dto(
            row,
            row.replies.map((reply) => dto(reply, [])),
          ),
        ),
        page: params.page,
        pageSize: params.pageSize,
        total,
      };
    },

    /** Which comments here are the member's own, and may still be edited. */
    async mine(member: Member, slug: string): Promise<MyCommentsResponse> {
      const sermon = await liveSermon(db, slug);
      const [rows, restricted, user] = await Promise.all([
        db.comment.findMany({
          where: {
            messageId: sermon.id,
            authorId: member.userId,
            status: CommentStatus.VISIBLE,
          },
          select: { publicId: true, createdAt: true },
        }),
        isRestricted(db, member),
        db.user.findUniqueOrThrow({
          where: { id: member.userId },
          select: nameSelect,
        }),
      ]);
      const now = new Date();
      return {
        canComment: !restricted,
        displayName: memberName(user),
        comments: rows.map((row) => {
          const until = editableUntil(row.createdAt);
          return {
            id: row.publicId,
            editableUntil:
              !restricted && until > now ? until.toISOString() : null,
          };
        }),
      };
    },

    async create(
      member: Member,
      slug: string,
      input: { body: unknown; replyTo?: string | undefined },
    ): Promise<{ id: string }> {
      const body = commentBody(input.body);
      return memberWrite(db, member, async (tx) => {
        await assertMayComment(tx, member);
        const sermon = await liveSermon(tx, slug);
        let parentId: string | null = null;
        if (input.replyTo !== undefined) {
          const parent = await tx.comment.findFirst({
            where: {
              publicId: input.replyTo,
              messageId: sermon.id,
              status: CommentStatus.VISIBLE,
            },
            select: { id: true, parentId: true },
          });
          if (parent === null) throw new NotFoundError();
          if (parent.parentId !== null) {
            throw new AppError(
              400,
              "REPLY_DEPTH",
              "Replies cannot be replied to.",
            );
          }
          // Members are locked one at a time, so the count needs its own lock.
          // Hidden replies count: a moderator may restore them.
          await lock(tx, LockKeys.comment(parent.id));
          // It may have been removed or deleted while we waited.
          const still = await tx.comment.count({
            where: { id: parent.id, status: CommentStatus.VISIBLE },
          });
          if (still === 0) throw new NotFoundError();
          const replies = await tx.comment.count({
            where: {
              parentId: parent.id,
              status: { in: [CommentStatus.VISIBLE, CommentStatus.HIDDEN] },
            },
          });
          if (replies >= COMMENT_LIMITS.replies) {
            throw new AppError(
              409,
              "REPLY_LIMIT",
              "This thread is full. Start a new comment instead.",
            );
          }
          parentId = parent.id;
        }
        // The member lock makes this check safe against double submission.
        const repeated = await tx.comment.findFirst({
          where: {
            authorId: member.userId,
            messageId: sermon.id,
            body,
            createdAt: {
              gt: new Date(
                Date.now() - COMMENT_LIMITS.duplicateWindowMinutes * MINUTE,
              ),
            },
          },
          select: { id: true },
        });
        if (repeated !== null) {
          throw new AppError(
            409,
            "DUPLICATE",
            "You have already posted that comment.",
          );
        }
        const created = await tx.comment.create({
          data: {
            messageId: sermon.id,
            authorId: member.userId,
            parentId,
            body,
          },
          select: { publicId: true },
        });
        return { id: created.publicId };
      });
    },

    async edit(
      member: Member,
      publicId: string,
      input: { body: unknown },
    ): Promise<void> {
      const body = commentBody(input.body);
      await memberWrite(db, member, async (tx) => {
        await assertMayComment(tx, member);
        const comment = await tx.comment.findFirst({
          where: {
            publicId,
            authorId: member.userId,
            status: CommentStatus.VISIBLE,
          },
          select: { id: true, createdAt: true, body: true },
        });
        if (comment === null) throw new NotFoundError();
        if (editableUntil(comment.createdAt) <= new Date()) {
          throw new AppError(
            409,
            "EDIT_WINDOW_CLOSED",
            `Comments can be edited for ${COMMENT_LIMITS.editWindowMinutes} minutes.`,
          );
        }
        // Saving the same text is not an edit (nor grounds for a new report).
        if (comment.body === body) return;
        const { count } = await tx.comment.updateMany({
          where: { id: comment.id, status: CommentStatus.VISIBLE },
          data: { body, editedAt: new Date() },
        });
        if (count === 0) throw new NotFoundError();
      });
    },

    /** Erases the text. A removed comment stays as the moderator left it. */
    async remove(member: Member, publicId: string): Promise<void> {
      await memberWrite(db, member, async (tx) => {
        const comment = await tx.comment.findFirst({
          where: { publicId, authorId: member.userId },
          select: { id: true },
        });
        if (comment === null) throw new NotFoundError();
        await lock(tx, LockKeys.comment(comment.id));
        const { count } = await tx.comment.updateMany({
          where: {
            id: comment.id,
            status: { in: [CommentStatus.VISIBLE, CommentStatus.HIDDEN] },
          },
          data: { status: CommentStatus.DELETED, body: "" },
        });
        if (count === 0) throw new NotFoundError();
        // Nothing is left to review. The author is recorded as the resolver.
        await tx.commentReport.updateMany({
          where: { commentId: comment.id, resolvedAt: null },
          data: { resolvedAt: new Date(), resolvedById: member.userId },
        });
      });
    },

    /**
     * One report per member per version of the text. Repeating it changes
     * nothing; after an edit, a dismissed comment can be reported again, and
     * the earlier report stays as history.
     */
    async report(
      member: Member,
      publicId: string,
      input: { reason?: unknown },
    ): Promise<void> {
      const reason =
        input.reason === undefined
          ? null
          : textField(input.reason, "reason", {
              max: COMMENT_LIMITS.reason,
            }) || null;
      await memberWrite(db, member, async (tx) => {
        const found = await visible(tx, publicId);
        // Held against deletion and moderation; then read again.
        await lock(tx, LockKeys.comment(found.id));
        const comment = await visible(tx, publicId);
        if (comment.authorId === member.userId) {
          throw new AppError(
            400,
            "CANNOT_REPORT",
            "You cannot report your own comment.",
          );
        }
        const open = await tx.commentReport.findFirst({
          where: {
            commentId: comment.id,
            reporterId: member.userId,
            resolvedAt: null,
          },
          select: { id: true },
        });
        if (open !== null) return;
        await tx.commentReport.createMany({
          data: [
            {
              commentId: comment.id,
              reporterId: member.userId,
              reason,
              contentAt: comment.editedAt ?? comment.createdAt,
            },
          ],
          skipDuplicates: true,
        });
      });
    },
  };
}

export type CommentService = ReturnType<typeof createCommentService>;
