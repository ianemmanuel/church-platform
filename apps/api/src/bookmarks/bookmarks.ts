/**
 * A member's saved sermons.
 *
 * Every query carries the member's own user id, so another member's bookmark
 * is never read. There is no staff path, and nothing here is logged or audited.
 * "Public" means the sermon has a live revision, whatever its working status.
 */
import type { DatabaseClient, Prisma } from "@repo/db";
import type { BookmarkListResponse, BookmarkStatus } from "@repo/types";
import {
  publicInclude,
  publicItems,
  type ContentServiceDeps,
} from "../content/messages.js";
import { NotFoundError } from "../http/errors.js";
import type { Member } from "../members/principal.js";
import { memberWrite } from "../members/write.js";

export function createBookmarkService(
  db: DatabaseClient,
  media: ContentServiceDeps["media"],
) {
  return {
    async list(
      member: Member,
      { page, pageSize }: { page: number; pageSize: number },
    ): Promise<BookmarkListResponse> {
      const where = {
        userId: member.userId,
        message: { liveRevisionId: { not: null } },
      } satisfies Prisma.SermonBookmarkWhereInput;
      const [total, rows] = await Promise.all([
        db.sermonBookmark.count({ where }),
        db.sermonBookmark.findMany({
          where,
          // The second key makes pages stable when two share a timestamp.
          orderBy: [{ createdAt: "desc" }, { messageId: "desc" }],
          skip: (page - 1) * pageSize,
          take: pageSize,
          select: {
            message: {
              select: { liveRevision: { include: publicInclude } },
            },
          },
        }),
      ]);
      const revisions = rows.flatMap((r) => r.message.liveRevision ?? []);
      return {
        items: await publicItems(media, revisions),
        page,
        pageSize,
        total,
      };
    },

    async status(member: Member, slug: string): Promise<BookmarkStatus> {
      const count = await db.sermonBookmark.count({
        where: { userId: member.userId, message: { slug } },
      });
      return { bookmarked: count > 0 };
    },

    /** Idempotent. A draft and a missing sermon are the same 404. */
    save(member: Member, slug: string): Promise<BookmarkStatus> {
      return memberWrite(db, member, async (tx) => {
        const sermon = await tx.message.findFirst({
          where: { slug, liveRevisionId: { not: null } },
          select: { id: true },
        });
        if (sermon === null) throw new NotFoundError();
        await tx.sermonBookmark.createMany({
          data: [{ userId: member.userId, messageId: sermon.id }],
          skipDuplicates: true,
        });
        return { bookmarked: true };
      });
    },

    /** Idempotent, and works after the sermon is unpublished. */
    remove(member: Member, slug: string): Promise<BookmarkStatus> {
      return memberWrite(db, member, async (tx) => {
        await tx.sermonBookmark.deleteMany({
          where: { userId: member.userId, message: { slug } },
        });
        return { bookmarked: false };
      });
    },
  };
}

export type BookmarkService = ReturnType<typeof createBookmarkService>;
