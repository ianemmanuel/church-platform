/**
 * Anonymous engagement counting and the aggregate staff dashboard.
 *
 * A visitor sends a random identifier that their browser replaces daily. Only
 * a hash of (day, sermon, identifier) is kept, so one visitor's rows cannot be
 * joined across sermons. It serves to count a sermon once per visitor per day
 * and is deleted by the cleanup command after about two days. No account, address or user
 * agent is involved, so figures are approximate by design.
 */
import { createHash } from "node:crypto";
import { Prisma, type DatabaseClient } from "@repo/db";
import type { AnalyticsResponse, EngagementKindDto } from "@repo/types";
import {
  assertPermission,
  type Principal,
} from "../authorization/principal.js";
import { NotFoundError } from "../http/errors.js";
import type { MediaService } from "../media/media-service.js";

const DAY_MS = 86_400_000;
/** UTC midnight of the day containing `at`. */
const utcDay = (at: Date) =>
  new Date(Math.floor(at.getTime() / DAY_MS) * DAY_MS);
const isoDay = (at: Date) => at.toISOString().slice(0, 10);

export function createEngagementService(
  db: DatabaseClient,
  {
    now = () => new Date(),
    media,
  }: {
    now?: () => Date;
    /** Signs cover images; without it every cover is null. */
    media?: Pick<MediaService, "readUrls">;
  } = {},
) {
  return {
    /** Counts once per visitor, sermon, kind and UTC day. */
    async record(
      slug: string,
      input: { kind: EngagementKindDto; visitorId: string },
    ): Promise<void> {
      const sermon = await db.message.findFirst({
        where: { slug, liveRevisionId: { not: null } },
        select: { id: true },
      });
      if (sermon === null) throw new NotFoundError();
      const day = isoDay(now());
      const hash = createHash("sha256")
        .update(`${day}:${sermon.id}:${input.visitorId.toLowerCase()}`)
        .digest("base64url");
      // One statement: the counter moves only if the dedup row is new, so
      // concurrent repeats cannot count twice.
      await db.$executeRaw(Prisma.sql`
        WITH fresh AS (
          INSERT INTO "engagement_dedup" ("day", "message_id", "kind", "visitor_hash")
          VALUES (${day}::date, ${sermon.id}::uuid, ${input.kind}::"engagement_kind", ${hash})
          ON CONFLICT DO NOTHING
          RETURNING "day", "message_id", "kind"
        )
        INSERT INTO "engagement_daily" ("day", "message_id", "kind", "count")
        SELECT "day", "message_id", "kind", 1 FROM fresh
        ON CONFLICT ("day", "message_id", "kind")
        DO UPDATE SET "count" = "engagement_daily"."count" + 1
      `);
    },

    async report(
      actor: Principal,
      days: 7 | 30 | 90,
    ): Promise<AnalyticsResponse> {
      assertPermission(actor, "analytics.view");
      const to = utcDay(now());
      const from = new Date(to.getTime() - (days - 1) * DAY_MS);
      const since = { gte: from };
      const [daily, perSermon, planEnrollments, planCompletions] =
        await Promise.all([
          db.engagementDaily.groupBy({
            by: ["day", "kind"],
            where: { day: { gte: from, lte: to } },
            _sum: { count: true },
          }),
          db.engagementDaily.groupBy({
            by: ["messageId", "kind"],
            where: { day: { gte: from, lte: to } },
            _sum: { count: true },
          }),
          // Current rows: leaving a plan or deleting an account lowers these.
          db.readingPlanEnrollment.count({ where: { startedAt: since } }),
          db.readingPlanEnrollment.count({ where: { completedAt: since } }),
        ]);

      const byDay = new Map<string, { views: number; reads: number }>();
      for (let t = from.getTime(); t <= to.getTime(); t += DAY_MS) {
        byDay.set(isoDay(new Date(t)), { views: 0, reads: 0 });
      }
      for (const row of daily) {
        const entry = byDay.get(isoDay(row.day));
        if (!entry) continue;
        entry[row.kind === "VIEW" ? "views" : "reads"] = row._sum.count ?? 0;
      }

      const bySermon = new Map<string, { views: number; reads: number }>();
      for (const row of perSermon) {
        const entry = bySermon.get(row.messageId) ?? { views: 0, reads: 0 };
        entry[row.kind === "VIEW" ? "views" : "reads"] = row._sum.count ?? 0;
        bySermon.set(row.messageId, entry);
      }
      const top = [...bySermon]
        .sort((a, b) => b[1].views - a[1].views || b[1].reads - a[1].reads)
        .slice(0, 10);
      const sermons = await db.message.findMany({
        where: { id: { in: top.map(([id]) => id) } },
        select: {
          id: true,
          slug: true,
          liveRevision: {
            select: {
              title: true,
              coverMedia: {
                select: { id: true, bucket: true, objectPath: true },
              },
            },
          },
        },
      });
      const found = new Map(sermons.map((s) => [s.id, s]));
      const coverUrls = await media?.readUrls(
        sermons.flatMap((s) => s.liveRevision?.coverMedia ?? []),
      );
      const series = [...byDay].map(([day, counts]) => ({ day, ...counts }));

      return {
        days,
        from: isoDay(from),
        to: isoDay(to),
        totals: {
          views: series.reduce((sum, d) => sum + d.views, 0),
          reads: series.reduce((sum, d) => sum + d.reads, 0),
          planEnrollments,
          planCompletions,
        },
        daily: series,
        topSermons: top.map(([id, counts]) => {
          const live = found.get(id)?.liveRevision;
          return {
            slug: found.get(id)?.slug ?? "",
            title: live?.title ?? "Unpublished sermon",
            coverUrl: coverUrls?.get(live?.coverMedia?.id ?? "") ?? null,
            ...counts,
          };
        }),
      };
    },
  };
}

export type EngagementService = ReturnType<typeof createEngagementService>;

/** Deletes dedup rows older than yesterday. Counters are kept. */
export async function cleanupEngagement(
  db: DatabaseClient,
  now: Date = new Date(),
): Promise<number> {
  const yesterday = new Date(utcDay(now).getTime() - DAY_MS);
  const { count } = await db.engagementDedup.deleteMany({
    where: { day: { lt: yesterday } },
  });
  return count;
}
