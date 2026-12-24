/**
 * Staff management of reading plans (`plans.manage`, checked here as well as
 * on the route). Once a plan has been published its days are frozen: they can
 * be corrected but never added, removed or renumbered.
 */
import { recordAudit, staffAudit } from "../audit/audit.js";
import {
  isPlanAction,
  planActions,
  planTransition,
  slugify,
} from "@repo/content";
import { titleConflict } from "../infrastructure/title-conflict.js";
import { ReadingPlanStatus, type DatabaseClient, type Prisma } from "@repo/db";
import type {
  AdminPlanDetail,
  AdminPlanListResponse,
  SermonOptionsResponse,
} from "@repo/types";
import {
  assertPermission,
  type Principal,
} from "../authorization/principal.js";
import { AppError, NotFoundError } from "../http/errors.js";
import { lock, LockKeys } from "../infrastructure/advisory-locks.js";
import { referenceDtos } from "./dto.js";
import {
  normalizePlan,
  type PlanDayInput,
  type RawPlanFields,
} from "./input.js";

type Tx = Prisma.TransactionClient;

const include = {
  days: {
    orderBy: { number: "asc" },
    include: { references: { orderBy: { position: "asc" } } },
  },
} satisfies Prisma.ReadingPlanInclude;
type Row = Prisma.ReadingPlanGetPayload<{ include: typeof include }>;

function detail(row: Row): AdminPlanDetail {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    description: row.description,
    status: row.status,
    version: row.version,
    structureFrozen: row.firstPublishedAt !== null,
    actions: planActions(row.status),
    canEdit: row.status !== ReadingPlanStatus.ARCHIVED,
    days: row.days.map((d) => ({
      number: d.number,
      title: d.title,
      reflection: d.reflection,
      sermonId: d.messageId,
      references: referenceDtos(d.references),
    })),
  };
}

const conflict = () =>
  new AppError(
    409,
    "VERSION_CONFLICT",
    "This plan was changed by someone else. Reload it and try again.",
  );

const incomplete = (message: string) =>
  new AppError(422, "INCOMPLETE", message);

/** What a plan needs before anyone can follow it. */
function assertFollowable(
  description: string,
  days: readonly { references: readonly unknown[] }[],
): void {
  if (description === "") throw incomplete("Add a description.");
  if (days.length === 0) throw incomplete("Add at least one day.");
  const empty = days.findIndex((d) => d.references.length === 0);
  if (empty !== -1) {
    throw incomplete(`Day ${empty + 1} needs a Scripture reference.`);
  }
}

/** Only sermons that are public now may be linked (kept links stay). */
async function assertSermons(
  tx: Tx,
  days: readonly PlanDayInput[],
  alreadyLinked: ReadonlySet<string>,
): Promise<void> {
  const added = [
    ...new Set(
      days.flatMap((d) =>
        d.sermonId === null || alreadyLinked.has(d.sermonId)
          ? []
          : [d.sermonId],
      ),
    ),
  ];
  const found = await tx.message.count({
    where: { id: { in: added }, liveRevisionId: { not: null } },
  });
  if (found !== added.length) {
    throw new AppError(
      400,
      "SERMON_NOT_AVAILABLE",
      "Only published sermons can be linked.",
    );
  }
}

async function createDays(
  tx: Tx,
  planId: string,
  days: readonly PlanDayInput[],
): Promise<void> {
  const created = await tx.readingPlanDay.createManyAndReturn({
    data: days.map((d, i) => ({
      planId,
      number: i + 1,
      title: d.title,
      reflection: d.reflection,
      messageId: d.sermonId,
    })),
    select: { id: true, number: true },
  });
  const ids = new Map(created.map((d) => [d.number, d.id]));
  await tx.readingPlanDayReference.createMany({
    data: days.flatMap((d, i) =>
      d.references.map((r, position) => ({
        dayId: ids.get(i + 1) as string,
        position,
        ...r,
      })),
    ),
  });
}

/** Corrects frozen days in place: same days, new words and references. */
async function updateDays(
  tx: Tx,
  row: Row,
  days: readonly PlanDayInput[],
): Promise<void> {
  if (days.length !== row.days.length) {
    throw new AppError(
      409,
      "STRUCTURE_FROZEN",
      "This plan has been published: days cannot be added or removed. Create a new plan instead.",
    );
  }
  for (const [i, next] of days.entries()) {
    const current = row.days[i] as Row["days"][number];
    const same =
      current.title === next.title &&
      current.reflection === next.reflection &&
      current.messageId === next.sermonId &&
      JSON.stringify(referenceDtos(current.references)) ===
        JSON.stringify(referenceDtos(next.references));
    if (same) continue;
    await tx.readingPlanDay.update({
      where: { id: current.id },
      data: {
        title: next.title,
        reflection: next.reflection,
        messageId: next.sermonId,
      },
    });
    await tx.readingPlanDayReference.deleteMany({
      where: { dayId: current.id },
    });
    await tx.readingPlanDayReference.createMany({
      data: next.references.map((r, position) => ({
        dayId: current.id,
        position,
        ...r,
      })),
    });
  }
}

async function uniqueSlug(tx: Tx, title: string, ownId?: string) {
  const base = slugify(title) || "plan";
  for (let n = 1; n < 1000; n += 1) {
    const candidate = n === 1 ? base : `${base.slice(0, 90)}-${n}`;
    const taken = await tx.readingPlan.findUnique({
      where: { slug: candidate },
      select: { id: true },
    });
    if (taken === null || taken.id === ownId) return candidate;
  }
  throw new AppError(409, "SLUG_UNAVAILABLE", "Choose a different title.");
}

const PLAN_EVENT = {
  publish: "plan.published",
  unpublish: "plan.unpublished",
  archive: "plan.archived",
} as const;

export function createPlanManagement(db: DatabaseClient) {
  async function load(tx: Tx | DatabaseClient, id: string): Promise<Row> {
    const row = await tx.readingPlan.findUnique({ where: { id }, include });
    if (row === null) throw new NotFoundError();
    return row;
  }

  async function locked(tx: Tx, id: string, expectedVersion: number) {
    await lock(tx, LockKeys.plan(id));
    const row = await load(tx, id);
    if (row.version !== expectedVersion) throw conflict();
    return row;
  }

  const transaction = <T>(run: (tx: Tx) => Promise<T>) =>
    // A year-long plan writes a few thousand rows.
    db.$transaction(run, { timeout: 30_000 });

  return {
    async list(
      actor: Principal,
      params: { page: number; pageSize: number },
    ): Promise<AdminPlanListResponse> {
      assertPermission(actor, "plans.manage");
      const [total, rows] = await Promise.all([
        db.readingPlan.count(),
        db.readingPlan.findMany({
          orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
          skip: (params.page - 1) * params.pageSize,
          take: params.pageSize,
          include: { _count: { select: { days: true } } },
        }),
      ]);
      return {
        items: rows.map((p) => ({
          id: p.id,
          title: p.title,
          status: p.status,
          dayCount: p._count.days,
          updatedAt: p.updatedAt.toISOString(),
        })),
        page: params.page,
        pageSize: params.pageSize,
        total,
      };
    },

    async get(actor: Principal, id: string): Promise<AdminPlanDetail> {
      assertPermission(actor, "plans.manage");
      return detail(await load(db, id));
    },

    async sermonOptions(actor: Principal): Promise<SermonOptionsResponse> {
      assertPermission(actor, "plans.manage");
      // Published titles only, which are public anyway.
      const rows = await db.message.findMany({
        where: { liveRevisionId: { not: null } },
        orderBy: [{ firstPublishedAt: "desc" }, { id: "desc" }],
        take: 500,
        select: { id: true, liveRevision: { select: { title: true } } },
      });
      return {
        items: rows.map((m) => ({
          id: m.id,
          title: m.liveRevision?.title ?? "",
        })),
      };
    },

    async create(
      actor: Principal,
      input: RawPlanFields,
    ): Promise<AdminPlanDetail> {
      assertPermission(actor, "plans.manage");
      const fields = normalizePlan(input);
      const title = fields.title;
      if (title === undefined) {
        throw new AppError(400, "INVALID_FIELD", "A title is required.");
      }
      const days = fields.days ?? [];
      const id = await transaction(async (tx) => {
        await assertSermons(tx, days, new Set());
        const plan = await tx.readingPlan.create({
          data: {
            title,
            slug: await uniqueSlug(tx, title),
            description: fields.description ?? "",
            createdById: actor.userId,
          },
        });
        await createDays(tx, plan.id, days);
        return plan.id;
      }).catch(titleConflict);
      return detail(await load(db, id));
    },

    async update(
      actor: Principal,
      id: string,
      input: { expectedVersion: number; fields: RawPlanFields },
    ): Promise<AdminPlanDetail> {
      assertPermission(actor, "plans.manage");
      const fields = normalizePlan(input.fields);
      await transaction(async (tx) => {
        const row = await locked(tx, id, input.expectedVersion);
        if (row.status === ReadingPlanStatus.ARCHIVED) {
          throw new AppError(
            409,
            "NOT_EDITABLE",
            "Archived plans cannot be edited.",
          );
        }
        const frozen = row.firstPublishedAt !== null;
        const description = fields.description ?? row.description;
        if (frozen) assertFollowable(description, fields.days ?? row.days);
        if (fields.days !== undefined) {
          await assertSermons(
            tx,
            fields.days,
            new Set(row.days.flatMap((d) => d.messageId ?? [])),
          );
          if (frozen) {
            await updateDays(tx, row, fields.days);
          } else {
            await tx.readingPlanDay.deleteMany({ where: { planId: id } });
            await createDays(tx, id, fields.days);
          }
        }
        await tx.readingPlan.update({
          where: { id },
          data: {
            version: { increment: 1 },
            description,
            ...(fields.title === undefined
              ? {}
              : {
                  title: fields.title,
                  ...(frozen
                    ? {}
                    : { slug: await uniqueSlug(tx, fields.title, id) }),
                }),
          },
        });
        // Editing a live plan changes what members are reading.
        if (row.status === ReadingPlanStatus.PUBLISHED) {
          await recordAudit(tx, staffAudit(actor), {
            action: "plan.updated",
            targetType: "reading_plan",
            targetId: id,
          });
        }
      }).catch(titleConflict);
      return detail(await load(db, id));
    },

    async transition(
      actor: Principal,
      id: string,
      action: string,
      expectedVersion: number,
    ): Promise<AdminPlanDetail> {
      assertPermission(actor, "plans.manage");
      if (!isPlanAction(action)) throw new NotFoundError();
      await transaction(async (tx) => {
        const row = await locked(tx, id, expectedVersion);
        const next = planTransition(row.status, action);
        if (next === null) {
          throw new AppError(
            409,
            "INVALID_TRANSITION",
            `This is not possible while the plan is ${row.status.toLowerCase()}.`,
          );
        }
        if (next === "PUBLISHED") {
          assertFollowable(row.description, row.days);
        }
        await tx.readingPlan.update({
          where: { id },
          data: {
            status: next,
            version: { increment: 1 },
            ...(next === "PUBLISHED" && row.firstPublishedAt === null
              ? { firstPublishedAt: new Date() }
              : {}),
          },
        });
        await recordAudit(tx, staffAudit(actor), {
          action: PLAN_EVENT[action],
          targetType: "reading_plan",
          targetId: id,
          metadata: { from: row.status, to: next },
        });
      });
      return detail(await load(db, id));
    },
  };
}

export type PlanManagement = ReturnType<typeof createPlanManagement>;
