/**
 * The member directory: opt-in, for signed-in members only. It publishes a
 * chosen display name and a random id, and nothing else about anyone. A
 * listing is visible only while its owner's account is active.
 */
import { publicName, validateDisplayName } from "@repo/content";
import {
  ExternalIdentityStatus,
  IdentityDomain,
  UserStatus,
  type DatabaseClient,
  type Prisma,
} from "@repo/db";
import type {
  DirectoryEntry,
  DirectoryListResponse,
  DirectoryStatus,
} from "@repo/types";
import { AppError, NotFoundError } from "../http/errors.js";
import { escapeLike } from "../infrastructure/input.js";
import type { Member } from "../members/principal.js";
import { memberWrite } from "../members/write.js";

/** The one definition of "visible", shared by search and lookup. */
const visible = (name?: string): Prisma.DirectoryListingWhereInput => ({
  user: {
    domain: IdentityDomain.PUBLIC,
    status: UserStatus.ACTIVE,
    externalIdentity: { is: { status: ExternalIdentityStatus.ACTIVE } },
    displayName: {
      not: null,
      ...(name
        ? { contains: escapeLike(name), mode: "insensitive" as const }
        : {}),
    },
  },
});

const select = {
  publicId: true,
  user: { select: { displayName: true } },
} satisfies Prisma.DirectoryListingSelect;

const entry = (
  row: Prisma.DirectoryListingGetPayload<{ select: typeof select }>,
): DirectoryEntry => ({
  id: row.publicId,
  // Checked again on the way out, like the name beside a comment.
  displayName: publicName(row.user.displayName) ?? "Member",
});

export function createDirectoryService(db: DatabaseClient) {
  return {
    async status(member: Member): Promise<DirectoryStatus> {
      const user = await db.user.findUniqueOrThrow({
        where: { id: member.userId },
        select: { displayName: true, directoryListing: true },
      });
      return {
        listed: user.directoryListing !== null,
        displayName: publicName(user.displayName),
      };
    },

    /** Idempotent. Refused without a display name the member chose. */
    join(member: Member): Promise<DirectoryStatus> {
      return memberWrite(db, member, async (tx) => {
        const user = await tx.user.findUniqueOrThrow({
          where: { id: member.userId },
          select: { displayName: true },
        });
        const name = validateDisplayName(user.displayName ?? "");
        if (!name.ok) {
          throw new AppError(
            409,
            "DISPLAY_NAME_REQUIRED",
            "Choose a display name before adding yourself to the directory.",
          );
        }
        await tx.directoryListing.createMany({
          data: [{ userId: member.userId }],
          skipDuplicates: true,
        });
        return { listed: true, displayName: name.value };
      });
    },

    /** Idempotent. */
    leave(member: Member): Promise<DirectoryStatus> {
      return memberWrite(db, member, async (tx) => {
        await tx.directoryListing.deleteMany({
          where: { userId: member.userId },
        });
        const user = await tx.user.findUniqueOrThrow({
          where: { id: member.userId },
          select: { displayName: true },
        });
        return { listed: false, displayName: publicName(user.displayName) };
      });
    },

    async list({
      q,
      page,
      pageSize,
    }: {
      q?: string | undefined;
      page: number;
      pageSize: number;
    }): Promise<DirectoryListResponse> {
      const where = visible(q?.trim());
      const [total, rows] = await Promise.all([
        db.directoryListing.count({ where }),
        db.directoryListing.findMany({
          where,
          // Names repeat: the second key keeps pages stable.
          orderBy: [{ user: { displayName: "asc" } }, { publicId: "asc" }],
          skip: (page - 1) * pageSize,
          take: pageSize,
          select,
        }),
      ]);
      return { items: rows.map(entry), page, pageSize, total };
    },

    /** Hidden, deleted and unknown ids are the same 404. */
    async get(publicId: string): Promise<DirectoryEntry> {
      const row = await db.directoryListing.findFirst({
        where: { publicId, ...visible() },
        select,
      });
      if (row === null) throw new NotFoundError();
      return entry(row);
    },
  };
}

export type DirectoryService = ReturnType<typeof createDirectoryService>;
