/**
 * Reading plans for visitors and members. Visitors see PUBLISHED plans only.
 * A member keeps access to a plan they started even after it is unpublished or
 * archived. Every member query is scoped by the member's own user id.
 */
import { nextPlanDay } from "@repo/content";
import { ReadingPlanStatus, type DatabaseClient, type Prisma } from "@repo/db";
import type {
  MemberPlan,
  MemberPlanListResponse,
  PublicPlan,
  PublicPlanListResponse,
} from "@repo/types";
import { AppError, NotFoundError } from "../http/errors.js";
import { lock, LockKeys } from "../infrastructure/advisory-locks.js";
import type { Member } from "../members/principal.js";
import { memberWrite } from "../members/write.js";
import { dayInclude, publicDay } from "./dto.js";

const planInclude = {
  days: { orderBy: { number: "asc" }, include: dayInclude },
} satisfies Prisma.ReadingPlanInclude;
type PlanRow = Prisma.ReadingPlanGetPayload<{ include: typeof planInclude }>;

const published = (plan: { status: ReadingPlanStatus }) =>
  plan.status === ReadingPlanStatus.PUBLISHED;

function publicPlan(plan: PlanRow): PublicPlan {
  const days = plan.days.map(publicDay);
  return {
    slug: plan.slug,
    title: plan.title,
    description: plan.description,
    dayCount: days.length,
    referenceCount: days.reduce((sum, d) => sum + d.references.length, 0),
    days,
  };
}

export function createPlanReader(db: DatabaseClient) {
  async function memberView(member: Member, slug: string): Promise<MemberPlan> {
    const plan = await db.readingPlan.findUnique({
      where: { slug },
      include: {
        ...planInclude,
        enrollments: {
          where: { userId: member.userId },
          include: {
            completions: { select: { day: { select: { number: true } } } },
          },
        },
      },
    });
    const enrollment = plan?.enrollments[0];
    if (!plan || (enrollment === undefined && !published(plan))) {
      throw new NotFoundError();
    }
    return {
      ...publicPlan(plan),
      isListed: published(plan),
      enrollment:
        enrollment === undefined
          ? null
          : {
              startedAt: enrollment.startedAt.toISOString(),
              completedAt: enrollment.completedAt?.toISOString() ?? null,
              completedDays: enrollment.completions
                .map((c) => c.day.number)
                .sort((a, b) => a - b),
            },
    };
  }

  /** The member's enrollment in a plan, or a refusal. */
  async function requireEnrollment(
    tx: Prisma.TransactionClient,
    member: Member,
    slug: string,
  ) {
    const enrollment = await tx.readingPlanEnrollment.findFirst({
      where: { userId: member.userId, plan: { slug } },
    });
    if (enrollment === null) {
      throw new AppError(404, "NOT_ENROLLED", "Start this plan first.");
    }
    return enrollment;
  }

  /** `completedAt` follows the completed days, never the client. */
  async function refreshCompletion(
    tx: Prisma.TransactionClient,
    enrollment: { id: string; planId: string; completedAt: Date | null },
  ): Promise<void> {
    const [days, done] = [
      await tx.readingPlanDay.count({ where: { planId: enrollment.planId } }),
      await tx.readingPlanDayCompletion.count({
        where: { enrollmentId: enrollment.id },
      }),
    ];
    const complete = days > 0 && done >= days;
    if (complete === (enrollment.completedAt !== null)) return;
    await tx.readingPlanEnrollment.update({
      where: { id: enrollment.id },
      data: { completedAt: complete ? new Date() : null },
    });
  }

  // Writes commit first and the view is read afterwards: nested reads do not
  // belong on a transaction's single connection.
  async function setDay(
    member: Member,
    slug: string,
    number: number,
    done: boolean,
  ): Promise<MemberPlan> {
    await memberWrite(db, member, async (tx) => {
      const enrollment = await requireEnrollment(tx, member, slug);
      const day = await tx.readingPlanDay.findUnique({
        where: { planId_number: { planId: enrollment.planId, number } },
        select: { id: true },
      });
      if (day === null) throw new NotFoundError();
      if (done) {
        await tx.readingPlanDayCompletion.createMany({
          data: [
            {
              enrollmentId: enrollment.id,
              dayId: day.id,
              planId: enrollment.planId,
            },
          ],
          skipDuplicates: true,
        });
      } else {
        await tx.readingPlanDayCompletion.deleteMany({
          where: { enrollmentId: enrollment.id, dayId: day.id },
        });
      }
      await refreshCompletion(tx, enrollment);
    });
    return memberView(member, slug);
  }

  return {
    async publicList(params: {
      page: number;
      pageSize: number;
    }): Promise<PublicPlanListResponse> {
      const where = { status: ReadingPlanStatus.PUBLISHED };
      const [total, plans] = await Promise.all([
        db.readingPlan.count({ where }),
        db.readingPlan.findMany({
          where,
          orderBy: [{ firstPublishedAt: "desc" }, { id: "desc" }],
          skip: (params.page - 1) * params.pageSize,
          take: params.pageSize,
          include: {
            days: { select: { _count: { select: { references: true } } } },
          },
        }),
      ]);
      return {
        items: plans.map((p) => ({
          slug: p.slug,
          title: p.title,
          description: p.description,
          dayCount: p.days.length,
          referenceCount: p.days.reduce(
            (sum, d) => sum + d._count.references,
            0,
          ),
        })),
        page: params.page,
        pageSize: params.pageSize,
        total,
      };
    },

    async publicGet(slug: string): Promise<PublicPlan> {
      const plan = await db.readingPlan.findUnique({
        where: { slug },
        include: planInclude,
      });
      if (!plan || !published(plan)) throw new NotFoundError();
      return publicPlan(plan);
    },

    async memberList(member: Member): Promise<MemberPlanListResponse> {
      const rows = await db.readingPlanEnrollment.findMany({
        where: { userId: member.userId },
        orderBy: [{ startedAt: "desc" }, { id: "desc" }],
        include: {
          plan: { include: { _count: { select: { days: true } } } },
          completions: { select: { day: { select: { number: true } } } },
        },
      });
      return {
        items: rows.map((e) => {
          const done = e.completions.map((c) => c.day.number);
          return {
            slug: e.plan.slug,
            title: e.plan.title,
            dayCount: e.plan._count.days,
            completedCount: done.length,
            nextDay: nextPlanDay(e.plan._count.days, done),
            startedAt: e.startedAt.toISOString(),
            completedAt: e.completedAt?.toISOString() ?? null,
            isListed: published(e.plan),
          };
        }),
      };
    },

    memberGet: memberView,

    /** Idempotent: starting a plan already started changes nothing. */
    async enroll(member: Member, slug: string): Promise<MemberPlan> {
      await memberWrite(db, member, async (tx) => {
        const found = await tx.readingPlan.findUnique({
          where: { slug },
          select: { id: true },
        });
        if (found === null) throw new NotFoundError();
        // Serialise with publish/unpublish/archive of this plan.
        await lock(tx, LockKeys.plan(found.id));
        const plan = await tx.readingPlan.findUniqueOrThrow({
          where: { id: found.id },
        });
        const existing = await tx.readingPlanEnrollment.findUnique({
          where: { planId_userId: { planId: plan.id, userId: member.userId } },
        });
        if (existing === null) {
          if (!published(plan)) throw new NotFoundError();
          await tx.readingPlanEnrollment.create({
            data: { planId: plan.id, userId: member.userId },
          });
        }
      });
      return memberView(member, slug);
    },

    /** Removes the member's progress. Idempotent. */
    leave(member: Member, slug: string): Promise<void> {
      return memberWrite(db, member, async (tx) => {
        await tx.readingPlanEnrollment.deleteMany({
          where: { userId: member.userId, plan: { slug } },
        });
      });
    },

    /** Starts over, keeping access to a plan that is no longer listed. */
    async restart(member: Member, slug: string): Promise<MemberPlan> {
      await memberWrite(db, member, async (tx) => {
        const enrollment = await requireEnrollment(tx, member, slug);
        await tx.readingPlanDayCompletion.deleteMany({
          where: { enrollmentId: enrollment.id },
        });
        await tx.readingPlanEnrollment.update({
          where: { id: enrollment.id },
          data: { startedAt: new Date(), completedAt: null },
        });
      });
      return memberView(member, slug);
    },

    completeDay: (member: Member, slug: string, day: number) =>
      setDay(member, slug, day, true),
    undoDay: (member: Member, slug: string, day: number) =>
      setDay(member, slug, day, false),
  };
}

export type PlanReader = ReturnType<typeof createPlanReader>;
