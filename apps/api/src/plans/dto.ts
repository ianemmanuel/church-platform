import type { Prisma } from "@repo/db";
import type { PlanDayDto, ScriptureReferenceDto } from "@repo/types";

/** A day with its references and, when published, its linked sermon. */
export const dayInclude = {
  references: { orderBy: { position: "asc" } },
  message: {
    select: { slug: true, liveRevision: { select: { title: true } } },
  },
} satisfies Prisma.ReadingPlanDayInclude;

export type DayRow = Prisma.ReadingPlanDayGetPayload<{
  include: typeof dayInclude;
}>;

export const referenceDtos = (
  rows: readonly ScriptureReferenceDto[],
): ScriptureReferenceDto[] =>
  rows.map(({ book, chapter, verseStart, verseEnd }) => ({
    book,
    chapter,
    verseStart,
    verseEnd,
  }));

export const publicDay = (row: DayRow): PlanDayDto => ({
  number: row.number,
  title: row.title,
  reflection: row.reflection,
  references: referenceDtos(row.references),
  // A sermon that is not public does not exist for readers.
  sermon: row.message?.liveRevision
    ? { slug: row.message.slug, title: row.message.liveRevision.title }
    : null,
});
