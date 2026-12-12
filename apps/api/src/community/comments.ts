/**
 * Sermon comments for visitors and members. Comments appear immediately and
 * are moderated afterwards. Hidden, removed and deleted text is never sent.
 * Only public identifiers leave this module.
 */
import { COMMENT_LIMITS } from "@repo/content";
import { CommentStatus, type DatabaseClient, type Prisma } from "@repo/db";
import type {
  MyCommentsResponse,
  PublicComment,
  PublicCommentListResponse,
} from "@repo/types";
import { AppError, NotFoundError } from "../http/errors.js";
import { textField } from "../infrastructure/input.js";
import type { Member } from "../members/principal.js";
import { memberWrite } from "../members/write.js";
import { memberName, nameSelect } from "./names.js";

type Tx = Prisma.TransactionClient;

const MINUTE = 60_000;
const editableUntil = (createdAt: Date) =>
  new Date(createdAt.getTime() + COMMENT_LIMITS.editWindowMinutes * MINUTE);

const commentBody = (value: unknown) =>
  textField(value, "body", { min: 1, max: COMMENT_LIMITS.body });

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
      select: { id: true, authorId: true },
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
              take: 100,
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
          select: { id: true, createdAt: true },
        });
        if (comment === null) throw new NotFoundError();
        if (editableUntil(comment.createdAt) <= new Date()) {
          throw new AppError(
            409,
            "EDIT_WINDOW_CLOSED",
            `Comments can be edited for ${COMMENT_LIMITS.editWindowMinutes} minutes.`,
          );
        }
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
        const { count } = await tx.comment.updateMany({
          where: {
            publicId,
            authorId: member.userId,
            status: { in: [CommentStatus.VISIBLE, CommentStatus.HIDDEN] },
          },
          data: { status: CommentStatus.DELETED, body: "" },
        });
        if (count === 0) throw new NotFoundError();
      });
    },

    /** Reporting the same comment again changes nothing. */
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
        const comment = await visible(tx, publicId);
        if (comment.authorId === member.userId) {
          throw new AppError(
            400,
            "CANNOT_REPORT",
            "You cannot report your own comment.",
          );
        }
        await tx.commentReport.createMany({
          data: [{ commentId: comment.id, reporterId: member.userId, reason }],
          skipDuplicates: true,
        });
      });
    },
  };
}

export type CommentService = ReturnType<typeof createCommentService>;
