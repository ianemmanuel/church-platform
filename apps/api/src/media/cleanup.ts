/**
 * Orphan cleanup and reconciliation for uploaded objects. Idempotent, safe to
 * run any number of times and concurrently with normal traffic; scheduled by
 * running `pnpm storage:cleanup` (see docs/content.md). No job system.
 *
 * Phase 1: SCHEDULE removal for objects nobody will use
 *   - EXPIRED     intent never finalized, past its signed-upload lifetime
 *                 plus a grace period (the browser may upload until then)
 *   - UNATTACHED  verified but never attached, older than the grace period
 *                 (covers: content creation failed, browser closed, ...)
 *   - UNREFERENCED attached once, but no message and no revision uses it any
 *                 more (a replaced cover), older than the grace period
 * Phase 2: REMOVE scheduled objects from storage
 *   - success → DELETED. Failure → stays CLEANUP_PENDING with a backoff and
 *     is retried on the next run. A row is never marked DELETED unless the
 *     provider reported success.
 *
 * Protection of attached media: every transition runs under the media's
 * advisory lock and re-reads the row, and removal re-checks that no message
 * or revision references the media. Attaching also needs that lock and the
 * UPLOADED/ATTACHED state, so a media row that is being scheduled cannot be
 * attached at the same time.
 */
import {
  MediaUploadStatus,
  type DatabaseClient,
  type MediaUpload,
  type Prisma,
} from "@repo/db";
import { lock, LockKeys } from "../infrastructure/advisory-locks.js";
import type { Logger } from "../infrastructure/logger.js";
import type { ObjectStorage } from "../storage/object-storage.js";
import { EXPIRY_GRACE_MS, UNATTACHED_GRACE_MS } from "./policy.js";

export interface CleanupOptions {
  /** Report what would happen; write nothing, call no storage method. */
  dryRun: boolean;
  /** Most rows handled per phase and run. */
  limit: number;
}

export interface CleanupReport {
  dryRun: boolean;
  scheduledExpired: number;
  scheduledUnattached: number;
  scheduledUnreferenced: number;
  removed: number;
  failed: number;
  /** Scheduled objects found referenced by content (never removed; a bug). */
  skippedReferenced: number;
  /** Dry run only: objects that would be removed now. */
  wouldRemove: number;
}

const BACKOFF_BASE_MS = 5 * 60 * 1000;
const BACKOFF_MAX_MS = 6 * 60 * 60 * 1000;

const unreferenced = {
  coverOf: { none: {} },
  revisionCoverOf: { none: {} },
} satisfies Prisma.MediaUploadWhereInput;

export interface CleanupDeps {
  db: DatabaseClient;
  /** Undefined: nothing can be removed; only scheduling can run. */
  storage: ObjectStorage | undefined;
  logger: Logger;
  now?: () => Date;
}

export async function runMediaCleanup(
  deps: CleanupDeps,
  options: CleanupOptions,
): Promise<CleanupReport> {
  const { db, logger } = deps;
  const now = deps.now ?? (() => new Date());
  const report: CleanupReport = {
    dryRun: options.dryRun,
    scheduledExpired: 0,
    scheduledUnattached: 0,
    scheduledUnreferenced: 0,
    removed: 0,
    failed: 0,
    skippedReferenced: 0,
    wouldRemove: 0,
  };

  /**
   * Phase 1 for one candidate: under the media lock, re-check that it still
   * matches the criteria, then schedule it.
   */
  async function schedule(
    candidate: Pick<MediaUpload, "id">,
    reason: string,
    stillMatches: (row: MediaUpload) => Prisma.MediaUploadWhereInput,
  ): Promise<boolean> {
    return db.$transaction(async (tx) => {
      await lock(tx, LockKeys.media(candidate.id));
      const result = await tx.mediaUpload.updateMany({
        where: { id: candidate.id, ...stillMatches(candidate as MediaUpload) },
        data: {
          status: MediaUploadStatus.CLEANUP_PENDING,
          cleanupReason: reason,
          nextCleanupAt: now(),
        },
      });
      return result.count === 1;
    });
  }

  const current = now();
  const expiredBefore = new Date(current.getTime() - EXPIRY_GRACE_MS);
  const staleBefore = new Date(current.getTime() - UNATTACHED_GRACE_MS);

  const expiredWhere = {
    status: MediaUploadStatus.PENDING_UPLOAD,
    expiresAt: { lt: expiredBefore },
  } satisfies Prisma.MediaUploadWhereInput;
  const unattachedWhere = {
    status: MediaUploadStatus.UPLOADED,
    updatedAt: { lt: staleBefore },
  } satisfies Prisma.MediaUploadWhereInput;
  const unreferencedWhere = {
    status: MediaUploadStatus.ATTACHED,
    updatedAt: { lt: staleBefore },
    ...unreferenced,
  } satisfies Prisma.MediaUploadWhereInput;

  for (const [where, reason, key] of [
    [expiredWhere, "EXPIRED", "scheduledExpired"],
    [unattachedWhere, "UNATTACHED", "scheduledUnattached"],
    [unreferencedWhere, "UNREFERENCED", "scheduledUnreferenced"],
  ] as const) {
    const candidates = await db.mediaUpload.findMany({
      where,
      select: { id: true },
      orderBy: { createdAt: "asc" },
      take: options.limit,
    });
    if (options.dryRun) {
      report[key] += candidates.length;
      continue;
    }
    for (const candidate of candidates) {
      if (await schedule(candidate, reason, () => where)) report[key] += 1;
    }
  }

  // Phase 2: scheduled objects whose retry time has come.
  const due = await db.mediaUpload.findMany({
    where: {
      status: MediaUploadStatus.CLEANUP_PENDING,
      OR: [{ nextCleanupAt: null }, { nextCleanupAt: { lte: now() } }],
    },
    orderBy: { nextCleanupAt: "asc" },
    take: options.limit,
  });
  if (options.dryRun) {
    // Rows that phase 1 would have scheduled are not in `due` yet.
    report.wouldRemove = due.length;
    return report;
  }
  if (deps.storage === undefined) {
    if (due.length > 0) {
      logger.warn(
        { pending: due.length },
        "Storage is not configured; scheduled objects stay pending",
      );
    }
    return report;
  }
  const storage = deps.storage;

  for (const candidate of due) {
    // Claim: under the lock, make sure it is still scheduled and unused.
    const claim = await db.$transaction(async (tx) => {
      await lock(tx, LockKeys.media(candidate.id));
      const row = await tx.mediaUpload.findFirst({
        where: { id: candidate.id, status: MediaUploadStatus.CLEANUP_PENDING },
        include: {
          _count: { select: { coverOf: true, revisionCoverOf: true } },
        },
      });
      if (row === null) return "gone" as const;
      if (row._count.coverOf > 0 || row._count.revisionCoverOf > 0) {
        return "referenced" as const;
      }
      return "ok" as const;
    });
    if (claim === "gone") continue;
    if (claim === "referenced") {
      report.skippedReferenced += 1;
      logger.error(
        { mediaId: candidate.id },
        "A media object scheduled for removal is still referenced; keeping it",
      );
      continue;
    }

    try {
      await storage.remove(candidate.bucket, [candidate.objectPath]);
    } catch (error) {
      report.failed += 1;
      const attempts = candidate.cleanupAttempts + 1;
      const delay = Math.min(
        BACKOFF_BASE_MS * 2 ** Math.min(attempts - 1, 10),
        BACKOFF_MAX_MS,
      );
      await db.mediaUpload.updateMany({
        where: { id: candidate.id, status: MediaUploadStatus.CLEANUP_PENDING },
        data: {
          cleanupAttempts: attempts,
          // A fixed code: provider messages may contain URLs or tokens.
          lastCleanupError: "STORAGE_REMOVE_FAILED",
          nextCleanupAt: new Date(now().getTime() + delay),
        },
      });
      logger.warn(
        {
          mediaId: candidate.id,
          attempts,
          err: error instanceof Error ? error.name : "unknown",
        },
        "Could not remove a media object; will retry",
      );
      continue;
    }

    // Provider reported success: only now is the row DELETED.
    await db.$transaction(async (tx) => {
      await lock(tx, LockKeys.media(candidate.id));
      await tx.mediaUpload.updateMany({
        where: { id: candidate.id, status: MediaUploadStatus.CLEANUP_PENDING },
        data: {
          status: MediaUploadStatus.DELETED,
          deletedAt: now(),
          nextCleanupAt: null,
          lastCleanupError: null,
        },
      });
    });
    report.removed += 1;
  }
  return report;
}
