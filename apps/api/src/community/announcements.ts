/**
 * Church announcements. Public readers see PUBLISHED ones from their start
 * time until they expire; published ones may be corrected in place.
 */
import { recordAudit, staffAudit } from "../audit/audit.js";
import {
  announcementActions,
  announcementTransition,
  ANNOUNCEMENT_LIMITS,
  isAnnouncementAction,
  slugify,
} from "@repo/content";
import { AnnouncementStatus, type DatabaseClient, type Prisma } from "@repo/db";
import type {
  AdminAnnouncement,
  AdminAnnouncementListResponse,
  PublicAnnouncement,
  PublicAnnouncementListResponse,
} from "@repo/types";
import {
  assertPermission,
  type Principal,
} from "../authorization/principal.js";
import { AppError, NotFoundError } from "../http/errors.js";
import { titleConflict } from "../infrastructure/title-conflict.js";
import { lock, LockKeys } from "../infrastructure/advisory-locks.js";
import { invalidField, lineField, textField } from "../infrastructure/input.js";

type Tx = Prisma.TransactionClient;
type Row = Prisma.AnnouncementGetPayload<object>;

export interface AnnouncementInput {
  title?: unknown;
  body?: unknown;
  /** ISO timestamps; null clears. */
  publishAt?: string | null | undefined;
  expiresAt?: string | null | undefined;
}

const liveAt = (now: Date): Prisma.AnnouncementWhereInput => ({
  status: AnnouncementStatus.PUBLISHED,
  publishAt: { lte: now },
  OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
});

const publicDto = (row: Row): PublicAnnouncement => ({
  slug: row.slug,
  title: row.title,
  body: row.body,
  publishedAt: (row.publishAt ?? row.createdAt).toISOString(),
});

function adminDto(row: Row): AdminAnnouncement {
  const now = new Date();
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    body: row.body,
    status: row.status,
    publishAt: row.publishAt?.toISOString() ?? null,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    version: row.version,
    isLive:
      row.status === AnnouncementStatus.PUBLISHED &&
      row.publishAt !== null &&
      row.publishAt <= now &&
      (row.expiresAt === null || row.expiresAt > now),
    actions: announcementActions(row.status),
    canEdit: row.status !== AnnouncementStatus.ARCHIVED,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function normalize(input: AnnouncementInput) {
  const out: {
    title?: string;
    body?: string;
    publishAt?: Date | null;
    expiresAt?: Date | null;
  } = {};
  if (input.title !== undefined) {
    out.title = lineField(input.title, "title", {
      min: 1,
      max: ANNOUNCEMENT_LIMITS.title,
    });
  }
  if (input.body !== undefined) {
    out.body = textField(input.body, "body", { max: ANNOUNCEMENT_LIMITS.body });
  }
  for (const key of ["publishAt", "expiresAt"] as const) {
    const value = input[key];
    if (value !== undefined) {
      out[key] = value === null ? null : new Date(value);
    }
  }
  return out;
}

function assertWindow(publishAt: Date | null, expiresAt: Date | null): void {
  if (expiresAt !== null && publishAt !== null && expiresAt <= publishAt) {
    throw invalidField("expiresAt", "Expiry must be after publication.");
  }
}

async function uniqueSlug(tx: Tx, title: string, ownId?: string) {
  const base = slugify(title) || "announcement";
  for (let n = 1; n < 1000; n += 1) {
    const candidate = n === 1 ? base : `${base.slice(0, 90)}-${n}`;
    const taken = await tx.announcement.findUnique({
      where: { slug: candidate },
      select: { id: true },
    });
    if (taken === null || taken.id === ownId) return candidate;
  }
  throw new AppError(409, "SLUG_UNAVAILABLE", "Choose a different title.");
}

export function createAnnouncementService(db: DatabaseClient) {
  async function locked(tx: Tx, id: string, expectedVersion: number) {
    await lock(tx, LockKeys.announcement(id));
    const row = await tx.announcement.findUnique({ where: { id } });
    if (row === null) throw new NotFoundError();
    if (row.version !== expectedVersion) {
      throw new AppError(
        409,
        "VERSION_CONFLICT",
        "This announcement was changed by someone else. Reload and try again.",
      );
    }
    return row;
  }

  return {
    async publicList(params: {
      page: number;
      pageSize: number;
    }): Promise<PublicAnnouncementListResponse> {
      const where = liveAt(new Date());
      const [total, rows] = await Promise.all([
        db.announcement.count({ where }),
        db.announcement.findMany({
          where,
          orderBy: [{ publishAt: "desc" }, { id: "desc" }],
          skip: (params.page - 1) * params.pageSize,
          take: params.pageSize,
        }),
      ]);
      return {
        items: rows.map(publicDto),
        page: params.page,
        pageSize: params.pageSize,
        total,
      };
    },

    async publicGet(slug: string): Promise<PublicAnnouncement> {
      const row = await db.announcement.findFirst({
        where: { slug, ...liveAt(new Date()) },
      });
      if (row === null) throw new NotFoundError();
      return publicDto(row);
    },

    async list(
      actor: Principal,
      params: { page: number; pageSize: number },
    ): Promise<AdminAnnouncementListResponse> {
      assertPermission(actor, "announcements.manage");
      const [total, rows] = await Promise.all([
        db.announcement.count(),
        db.announcement.findMany({
          orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
          skip: (params.page - 1) * params.pageSize,
          take: params.pageSize,
        }),
      ]);
      return {
        items: rows.map(adminDto),
        page: params.page,
        pageSize: params.pageSize,
        total,
      };
    },

    async get(actor: Principal, id: string): Promise<AdminAnnouncement> {
      assertPermission(actor, "announcements.manage");
      const row = await db.announcement.findUnique({ where: { id } });
      if (row === null) throw new NotFoundError();
      return adminDto(row);
    },

    async create(
      actor: Principal,
      input: AnnouncementInput,
    ): Promise<AdminAnnouncement> {
      assertPermission(actor, "announcements.manage");
      const fields = normalize(input);
      const title = fields.title;
      if (title === undefined) {
        throw invalidField("title", "A title is required.");
      }
      assertWindow(fields.publishAt ?? null, fields.expiresAt ?? null);
      return db
        .$transaction(async (tx) =>
          adminDto(
            await tx.announcement.create({
              data: {
                ...fields,
                title,
                slug: await uniqueSlug(tx, title),
                createdById: actor.userId,
              },
            }),
          ),
        )
        .catch(titleConflict);
    },

    async update(
      actor: Principal,
      id: string,
      expectedVersion: number,
      input: AnnouncementInput,
    ): Promise<AdminAnnouncement> {
      assertPermission(actor, "announcements.manage");
      const fields = normalize(input);
      return db
        .$transaction(async (tx) => {
          const row = await locked(tx, id, expectedVersion);
          if (row.status === AnnouncementStatus.ARCHIVED) {
            throw new AppError(
              409,
              "NOT_EDITABLE",
              "Archived announcements cannot be edited.",
            );
          }
          const publishAt =
            fields.publishAt === undefined ? row.publishAt : fields.publishAt;
          const expiresAt =
            fields.expiresAt === undefined ? row.expiresAt : fields.expiresAt;
          if (row.status === AnnouncementStatus.PUBLISHED) {
            if (publishAt === null) {
              throw invalidField(
                "publishAt",
                "A publication time is required.",
              );
            }
            if ((fields.body ?? row.body) === "") {
              throw invalidField("body", "Add the announcement text.");
            }
          }
          assertWindow(publishAt, expiresAt);
          // Editing a published announcement changes what visitors read.
          if (row.status === AnnouncementStatus.PUBLISHED) {
            await recordAudit(tx, staffAudit(actor), {
              action: "announcement.updated",
              targetType: "announcement",
              targetId: id,
            });
          }
          return adminDto(
            await tx.announcement.update({
              where: { id },
              data: {
                ...fields,
                version: { increment: 1 },
                ...(row.status === AnnouncementStatus.DRAFT && fields.title
                  ? { slug: await uniqueSlug(tx, fields.title, id) }
                  : {}),
              },
            }),
          );
        })
        .catch(titleConflict);
    },

    async transition(
      actor: Principal,
      id: string,
      action: string,
      expectedVersion: number,
    ): Promise<AdminAnnouncement> {
      assertPermission(actor, "announcements.manage");
      if (!isAnnouncementAction(action)) throw new NotFoundError();
      return db.$transaction(async (tx) => {
        const row = await locked(tx, id, expectedVersion);
        const next = announcementTransition(row.status, action);
        if (next === null) {
          throw new AppError(
            409,
            "INVALID_TRANSITION",
            `This is not possible while it is ${row.status.toLowerCase()}.`,
          );
        }
        const publishAt = row.publishAt ?? new Date();
        if (next === "PUBLISHED") {
          if (row.body === "") {
            throw new AppError(422, "INCOMPLETE", "Add the announcement text.");
          }
          assertWindow(publishAt, row.expiresAt);
        }
        await recordAudit(tx, staffAudit(actor), {
          action:
            action === "publish"
              ? "announcement.published"
              : "announcement.archived",
          targetType: "announcement",
          targetId: id,
          metadata: { from: row.status, to: next },
        });
        return adminDto(
          await tx.announcement.update({
            where: { id },
            data: {
              status: next,
              version: { increment: 1 },
              ...(next === "PUBLISHED" ? { publishAt } : {}),
            },
          }),
        );
      });
    },
  };
}

export type AnnouncementService = ReturnType<typeof createAnnouncementService>;
