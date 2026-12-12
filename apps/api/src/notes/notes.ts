/**
 * A member's private study notes.
 *
 * Every query carries the member's own user id in its WHERE clause: another
 * member's note is never read and then checked, it is simply not found. There
 * is no staff path to notes, and nothing here is logged.
 */
import { NOTE_LIMITS, normalizeTags } from "@repo/content";
import { ReadingPlanStatus, type DatabaseClient, type Prisma } from "@repo/db";
import type {
  NotePlanLink,
  NoteSermonLink,
  StudyNote,
  StudyNoteListResponse,
} from "@repo/types";
import { AppError, NotFoundError } from "../http/errors.js";
import {
  invalidField,
  lineField,
  scriptureList,
  textField,
} from "../infrastructure/input.js";
import type { Member } from "../members/principal.js";
import { memberWrite } from "../members/write.js";

type Tx = Prisma.TransactionClient;

/** Absent keeps the current value; null removes a link. */
export interface NoteInput {
  title?: unknown;
  body?: unknown;
  tags?: unknown;
  scripture?: unknown;
  sermonSlug?: string | null | undefined;
  planSlug?: string | null | undefined;
  planDay?: number | null | undefined;
}

export interface NoteQuery {
  q?: string | undefined;
  book?: string | undefined;
  tag?: string | undefined;
  sermon?: string | undefined;
  plan?: string | undefined;
  page: number;
  pageSize: number;
}

const include = (userId: string) =>
  ({
    references: { orderBy: { position: "asc" } },
    message: {
      select: { slug: true, liveRevision: { select: { title: true } } },
    },
    plan: {
      select: {
        slug: true,
        title: true,
        status: true,
        enrollments: { where: { userId }, select: { id: true } },
      },
    },
    planDay: { select: { number: true } },
  }) satisfies Prisma.StudyNoteInclude;

type Row = Prisma.StudyNoteGetPayload<{ include: ReturnType<typeof include> }>;

const sermonLink = (row: Row): NoteSermonLink | null => {
  if (row.message === null) return null;
  return row.message.liveRevision
    ? {
        available: true,
        slug: row.message.slug,
        title: row.message.liveRevision.title,
      }
    : { available: false };
};

const planLink = (row: Row): NotePlanLink | null => {
  const plan = row.plan;
  if (plan === null) return null;
  return plan.status === ReadingPlanStatus.PUBLISHED ||
    plan.enrollments.length > 0
    ? {
        available: true,
        slug: plan.slug,
        title: plan.title,
        day: row.planDay?.number ?? null,
      }
    : { available: false };
};

const base = (row: Row) => ({
  id: row.id,
  title: row.title,
  tags: row.tags,
  scripture: row.references.map(({ book, chapter, verseStart, verseEnd }) => ({
    book,
    chapter,
    verseStart,
    verseEnd,
  })),
  sermon: sermonLink(row),
  plan: planLink(row),
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

const detail = (row: Row): StudyNote => ({
  ...base(row),
  body: row.body,
  version: row.version,
});

function excerpt(body: string): string {
  const flat = body.replace(/\s+/g, " ").trim();
  return flat.length > 180 ? `${flat.slice(0, 180)}…` : flat;
}

const escapeLike = (value: string) => value.replace(/[\\%_]/g, "\\$&");

/** Validates the supplied fields (absent ones are left out). */
function normalize(input: NoteInput) {
  const out: {
    title?: string;
    body?: string;
    tags?: string[];
  } = {};
  if (input.title !== undefined) {
    out.title = lineField(input.title, "title", {
      min: 1,
      max: NOTE_LIMITS.title,
    });
  }
  if (input.body !== undefined) {
    out.body = textField(input.body, "body", { max: NOTE_LIMITS.body });
  }
  if (input.tags !== undefined) {
    const result = normalizeTags(input.tags);
    if (!result.ok) throw invalidField("tags", result.message);
    out.tags = result.tags;
  }
  const scripture =
    input.scripture === undefined
      ? undefined
      : scriptureList(input.scripture, NOTE_LIMITS.references, "A note");
  return { fields: out, scripture };
}

const unavailable = (what: string) =>
  new AppError(400, "NOT_AVAILABLE", `That ${what} is not available.`);

interface Links {
  messageId?: string | null;
  planId?: string | null;
  planDayId?: string | null;
}

/** Turns link slugs into ids, allowing only what this member can see now. */
async function resolveLinks(
  tx: Tx,
  member: Member,
  input: NoteInput,
  currentPlanId: string | null,
): Promise<Links> {
  const links: Links = {};
  if (input.sermonSlug !== undefined) {
    if (input.sermonSlug === null) links.messageId = null;
    else {
      const sermon = await tx.message.findFirst({
        where: { slug: input.sermonSlug, liveRevisionId: { not: null } },
        select: { id: true },
      });
      if (sermon === null) throw unavailable("sermon");
      links.messageId = sermon.id;
    }
  }
  let planId = currentPlanId;
  if (input.planSlug !== undefined) {
    if (input.planSlug === null) planId = null;
    else {
      const plan = await tx.readingPlan.findFirst({
        where: {
          slug: input.planSlug,
          OR: [
            { status: ReadingPlanStatus.PUBLISHED },
            { enrollments: { some: { userId: member.userId } } },
          ],
        },
        select: { id: true },
      });
      if (plan === null) throw unavailable("reading plan");
      planId = plan.id;
    }
    links.planId = planId;
    // A day belongs to its plan: changing the plan drops it.
    if (planId !== currentPlanId) links.planDayId = null;
  }
  if (input.planDay !== undefined) {
    if (input.planDay === null) links.planDayId = null;
    else {
      const day =
        planId === null
          ? null
          : await tx.readingPlanDay.findUnique({
              where: { planId_number: { planId, number: input.planDay } },
              select: { id: true },
            });
      if (day === null) throw unavailable("plan day");
      links.planDayId = day.id;
    }
  }
  return links;
}

const referenceRows = (
  noteId: string,
  references: ReturnType<typeof scriptureList>,
) => references.map((r, position) => ({ noteId, position, ...r }));

export function createNoteService(db: DatabaseClient) {
  /** The note only if it is this member's; anything else is not found. */
  async function get(member: Member, id: string): Promise<StudyNote> {
    const row = await db.studyNote.findFirst({
      where: { id, userId: member.userId },
      include: include(member.userId),
    });
    if (row === null) throw new NotFoundError();
    return detail(row);
  }

  return {
    get,

    async list(
      member: Member,
      query: NoteQuery,
    ): Promise<StudyNoteListResponse> {
      const where: Prisma.StudyNoteWhereInput = { userId: member.userId };
      const q = query.q?.trim();
      if (q) {
        const contains = escapeLike(q);
        where.OR = [
          { title: { contains, mode: "insensitive" } },
          { body: { contains, mode: "insensitive" } },
        ];
      }
      if (query.book) where.references = { some: { book: query.book } };
      if (query.tag) where.tags = { has: query.tag.trim().toLowerCase() };
      if (query.sermon) where.message = { slug: query.sermon };
      if (query.plan) where.plan = { slug: query.plan };

      const [total, rows, tagged] = await Promise.all([
        db.studyNote.count({ where }),
        db.studyNote.findMany({
          where,
          orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
          include: include(member.userId),
        }),
        db.studyNote.findMany({
          where: { userId: member.userId },
          select: { tags: true },
        }),
      ]);
      return {
        items: rows.map((row) => ({
          ...base(row),
          excerpt: excerpt(row.body),
        })),
        page: query.page,
        pageSize: query.pageSize,
        total,
        tags: [...new Set(tagged.flatMap((n) => n.tags))].sort(),
      };
    },

    async create(member: Member, input: NoteInput): Promise<StudyNote> {
      const { fields, scripture } = normalize(input);
      const title = fields.title;
      if (title === undefined) {
        throw invalidField("title", "A title is required.");
      }
      const id = await memberWrite(db, member, async (tx) => {
        const held = await tx.studyNote.count({
          where: { userId: member.userId },
        });
        if (held >= NOTE_LIMITS.perMember) {
          throw new AppError(
            409,
            "LIMIT_REACHED",
            `You can keep at most ${NOTE_LIMITS.perMember} notes.`,
          );
        }
        const links = await resolveLinks(tx, member, input, null);
        const note = await tx.studyNote.create({
          data: { ...fields, ...links, title, userId: member.userId },
          select: { id: true },
        });
        if (scripture?.length) {
          await tx.studyNoteReference.createMany({
            data: referenceRows(note.id, scripture),
          });
        }
        return note.id;
      });
      return get(member, id);
    },

    async update(
      member: Member,
      id: string,
      expectedVersion: number,
      input: NoteInput,
    ): Promise<StudyNote> {
      const { fields, scripture } = normalize(input);
      // The member lock serialises this member's writes, so the version read
      // here cannot move before the update.
      await memberWrite(db, member, async (tx) => {
        const current = await tx.studyNote.findFirst({
          where: { id, userId: member.userId },
          select: { version: true, planId: true },
        });
        if (current === null) throw new NotFoundError();
        if (current.version !== expectedVersion) {
          throw new AppError(
            409,
            "VERSION_CONFLICT",
            "This note was changed somewhere else. Reload it and try again.",
          );
        }
        const links = await resolveLinks(tx, member, input, current.planId);
        await tx.studyNote.update({
          where: { id, userId: member.userId },
          data: { ...fields, ...links, version: { increment: 1 } },
        });
        if (scripture !== undefined) {
          await tx.studyNoteReference.deleteMany({ where: { noteId: id } });
          await tx.studyNoteReference.createMany({
            data: referenceRows(id, scripture),
          });
        }
      });
      return get(member, id);
    },

    /** Permanent. */
    async remove(member: Member, id: string): Promise<void> {
      await memberWrite(db, member, async (tx) => {
        const { count } = await tx.studyNote.deleteMany({
          where: { id, userId: member.userId },
        });
        if (count === 0) throw new NotFoundError();
      });
    },
  };
}

export type NoteService = ReturnType<typeof createNoteService>;
