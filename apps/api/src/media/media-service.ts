/**
 * The upload lifecycle. The API authorizes and verifies; the browser sends
 * the file bytes straight to object storage.
 *
 *   createUploadIntent  → row PENDING_UPLOAD (committed BEFORE storage is
 *                         asked), signed upload authorization for one
 *                         server-chosen path
 *   (browser uploads directly to storage)
 *   finalizeUpload      → looks the object up from the intent (never from
 *                         client input), verifies size, type and header,
 *                         then UPLOADED. Safe to repeat.
 *   attach (content)    → UPLOADED → ATTACHED, bound to one message
 *   discardUpload       → CLEANUP_PENDING; `cleanup.ts` removes the object
 *
 * Failure handling is state-based: nothing here deletes an object inline.
 * Anything wrong marks the row CLEANUP_PENDING and the (idempotent, retried)
 * cleanup removes the object, so a crash can never lose track of an object.
 */
import { randomUUID } from "node:crypto";
import {
  MediaUploadStatus,
  MediaPurpose,
  type DatabaseClient,
  type MediaUpload,
} from "@repo/db";
import type {
  UploadIntentRequest,
  UploadIntentResponse,
  UploadStatusResponse,
} from "@repo/types";
import { assertContentAuthor } from "../content/access.js";
import { AppError } from "../http/errors.js";
import { lock, LockKeys } from "../infrastructure/advisory-locks.js";
import type { Logger } from "../infrastructure/logger.js";
import type { Principal } from "../authorization/principal.js";
import {
  StorageUnavailableError,
  type ObjectStorage,
} from "../storage/object-storage.js";
import { IMAGE_HEADER_BYTES, sniffImage } from "./image-header.js";
import {
  COVER_IMAGE_LIMITS,
  MAX_OUTSTANDING_UPLOADS,
  SIGNED_UPLOAD_TTL_MS,
  validateIntent,
} from "./policy.js";

export interface MediaServiceDeps {
  db: DatabaseClient;
  /** Undefined: storage is not configured; upload routes answer 503. */
  storage: ObjectStorage | undefined;
  logger: Logger;
  /** Lifetime of signed read URLs handed to browsers. */
  readTtlSeconds: number;
  now?: () => Date;
}

export interface MediaService {
  createUploadIntent(
    actor: Principal,
    request: UploadIntentRequest,
  ): Promise<UploadIntentResponse>;
  finalizeUpload(
    actor: Principal,
    uploadId: string,
  ): Promise<UploadStatusResponse>;
  discardUpload(actor: Principal, uploadId: string): Promise<void>;
  /** Signed read URLs for media rows; failures yield no URL (never throw). */
  readUrls(
    media: readonly Pick<MediaUpload, "id" | "bucket" | "objectPath">[],
  ): Promise<Map<string, string>>;
}

const unavailable = () =>
  new AppError(
    503,
    "STORAGE_UNAVAILABLE",
    "Media storage is not available right now.",
  );

export function createMediaService(deps: MediaServiceDeps): MediaService {
  const { db, logger } = deps;
  const now = deps.now ?? (() => new Date());

  const requireStorage = (): ObjectStorage => {
    if (deps.storage === undefined) {
      throw new AppError(
        503,
        "STORAGE_NOT_CONFIGURED",
        "Media storage is not configured on this server.",
      );
    }
    return deps.storage;
  };

  /** Owner-only lookup. Other people's uploads look like missing ones. */
  async function ownedUpload(
    actor: Principal & { userId: string },
    id: string,
  ) {
    const row = await db.mediaUpload.findUnique({ where: { id } });
    if (row?.uploaderId !== actor.userId) {
      throw new AppError(404, "NOT_FOUND", "Upload not found.");
    }
    return row;
  }

  async function statusOf(row: MediaUpload): Promise<UploadStatusResponse> {
    let previewUrl: string | null = null;
    if (
      row.status === MediaUploadStatus.UPLOADED ||
      row.status === MediaUploadStatus.ATTACHED
    ) {
      previewUrl = (await readUrls([row])).get(row.id) ?? null;
    }
    return {
      uploadId: row.id,
      status: row.status,
      width: row.verifiedWidth,
      height: row.verifiedHeight,
      size: row.verifiedSize,
      previewUrl,
    };
  }

  async function readUrls(
    media: readonly Pick<MediaUpload, "id" | "bucket" | "objectPath">[],
  ): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    if (deps.storage === undefined || media.length === 0) return out;
    const byBucket = new Map<string, (typeof media)[number][]>();
    for (const m of media) {
      byBucket.set(m.bucket, [...(byBucket.get(m.bucket) ?? []), m]);
    }
    for (const [bucket, rows] of byBucket) {
      try {
        const urls = await deps.storage.createSignedReadUrls(
          bucket,
          rows.map((r) => r.objectPath),
          deps.readTtlSeconds,
        );
        for (const row of rows) {
          const url = urls.get(row.objectPath);
          if (url !== undefined) out.set(row.id, url);
        }
      } catch (error) {
        // Pages still render, just without images.
        logger.warn(
          { err: error instanceof Error ? error.name : "unknown" },
          "Could not sign media read URLs",
        );
      }
    }
    return out;
  }

  /** The object is unusable: schedule its removal and tell the caller. */
  async function reject(
    row: MediaUpload,
    code: string,
    message: string,
  ): Promise<never> {
    await db.$transaction(async (tx) => {
      await lock(tx, LockKeys.media(row.id));
      await tx.mediaUpload.updateMany({
        where: { id: row.id, status: MediaUploadStatus.PENDING_UPLOAD },
        data: {
          status: MediaUploadStatus.CLEANUP_PENDING,
          cleanupReason: `REJECTED_${code}`,
          nextCleanupAt: now(),
        },
      });
    });
    throw new AppError(422, code, message);
  }

  return {
    readUrls,

    async createUploadIntent(actor, request) {
      assertContentAuthor(actor);
      const storage = requireStorage();

      const checked = validateIntent(request);
      if (!checked.ok) throw new AppError(400, checked.code, checked.message);

      const current = now();
      const outstanding = await db.mediaUpload.count({
        where: {
          uploaderId: actor.userId,
          OR: [
            {
              status: MediaUploadStatus.PENDING_UPLOAD,
              expiresAt: { gt: current },
            },
            { status: MediaUploadStatus.UPLOADED },
          ],
        },
      });
      if (outstanding >= MAX_OUTSTANDING_UPLOADS) {
        throw new AppError(
          429,
          "TOO_MANY_UPLOADS",
          "Too many uploads are waiting. Attach or discard some first.",
        );
      }

      // The path is server-generated: a random id and a type-derived
      // extension. Nothing the client sent (name, folder) reaches it.
      const id = randomUUID();
      const objectPath = `covers/${id}.${checked.extension}`;
      const bucket = storage.defaultBucket;
      const expiresAt = new Date(current.getTime() + SIGNED_UPLOAD_TTL_MS);

      // Record first, then ask storage: a crash in between leaves a row the
      // cleanup will expire, never an unknown object.
      await db.mediaUpload.create({
        data: {
          id,
          purpose: MediaPurpose.MESSAGE_COVER,
          bucket,
          objectPath,
          uploaderId: actor.userId,
          expectedMimeType: checked.contentType,
          maxBytes: COVER_IMAGE_LIMITS.maxBytes,
          expiresAt,
        },
      });

      let signed;
      try {
        signed = await storage.createSignedUpload(bucket, objectPath);
      } catch (error) {
        await db.mediaUpload.update({
          where: { id },
          data: {
            status: MediaUploadStatus.CLEANUP_PENDING,
            cleanupReason: "AUTHORIZATION_FAILED",
            nextCleanupAt: now(),
          },
        });
        logger.error(
          { err: error instanceof Error ? error.name : "unknown" },
          "Could not create a signed upload",
        );
        throw unavailable();
      }

      return {
        uploadId: id,
        bucket,
        path: signed.path,
        token: signed.token,
        contentType: checked.contentType,
        maxBytes: COVER_IMAGE_LIMITS.maxBytes,
        expiresAt: expiresAt.toISOString(),
      };
    },

    async finalizeUpload(actor, uploadId) {
      assertContentAuthor(actor);
      const storage = requireStorage();
      const row = await ownedUpload(actor, uploadId);

      // A repeated request after success (or a lost response) just reports.
      if (
        row.status === MediaUploadStatus.UPLOADED ||
        row.status === MediaUploadStatus.ATTACHED
      ) {
        return statusOf(row);
      }
      if (row.status !== MediaUploadStatus.PENDING_UPLOAD) {
        throw new AppError(409, "UPLOAD_CLOSED", "This upload was discarded.");
      }
      if (row.expiresAt.getTime() < now().getTime()) {
        throw new AppError(
          409,
          "UPLOAD_EXPIRED",
          "This upload expired. Start the upload again.",
        );
      }

      // The object is located from the SERVER-SIDE intent only.
      let info;
      let header;
      try {
        info = await storage.getObjectInfo(row.bucket, row.objectPath);
        header =
          info === null
            ? null
            : await storage.readHeader(
                row.bucket,
                row.objectPath,
                IMAGE_HEADER_BYTES,
              );
      } catch (error) {
        if (error instanceof StorageUnavailableError) {
          logger.warn(
            { uploadId },
            "Storage lookup failed during finalization",
          );
          throw unavailable();
        }
        throw error;
      }
      if (info === null || header === null) {
        // Not there (yet): the same request may be retried.
        throw new AppError(
          409,
          "NOT_UPLOADED",
          "The file has not arrived in storage. Upload it, then try again.",
        );
      }

      if (info.size < 1 || info.size > row.maxBytes) {
        return reject(row, "FILE_TOO_LARGE", "The uploaded file is too large.");
      }
      if (
        info.contentType.split(";")[0]?.trim().toLowerCase() !==
        row.expectedMimeType
      ) {
        return reject(
          row,
          "TYPE_MISMATCH",
          "The uploaded file's type is not the one that was authorized.",
        );
      }
      const sniffed = sniffImage(header);
      if (sniffed?.mimeType !== row.expectedMimeType) {
        return reject(
          row,
          "NOT_AN_IMAGE",
          "The uploaded file is not a valid image of the authorized type.",
        );
      }
      if (
        (sniffed.width !== null &&
          sniffed.width > COVER_IMAGE_LIMITS.maxDimension) ||
        (sniffed.height !== null &&
          sniffed.height > COVER_IMAGE_LIMITS.maxDimension) ||
        sniffed.width === 0 ||
        sniffed.height === 0
      ) {
        return reject(
          row,
          "DIMENSIONS",
          "The image dimensions are not allowed.",
        );
      }

      const updated = await db.$transaction(async (tx) => {
        await lock(tx, LockKeys.media(row.id));
        const fresh = await tx.mediaUpload.findUniqueOrThrow({
          where: { id: row.id },
        });
        // Another finalize (or cleanup) got here first: report what is.
        if (fresh.status !== MediaUploadStatus.PENDING_UPLOAD) return fresh;
        return tx.mediaUpload.update({
          where: { id: row.id },
          data: {
            status: MediaUploadStatus.UPLOADED,
            verifiedSize: info.size,
            verifiedMimeType: sniffed.mimeType,
            verifiedWidth: sniffed.width,
            verifiedHeight: sniffed.height,
          },
        });
      });
      if (
        updated.status !== MediaUploadStatus.UPLOADED &&
        updated.status !== MediaUploadStatus.ATTACHED
      ) {
        throw new AppError(409, "UPLOAD_CLOSED", "This upload was discarded.");
      }
      return statusOf(updated);
    },

    async discardUpload(actor, uploadId) {
      assertContentAuthor(actor);
      const row = await ownedUpload(actor, uploadId);
      await db.$transaction(async (tx) => {
        await lock(tx, LockKeys.media(row.id));
        const fresh = await tx.mediaUpload.findUniqueOrThrow({
          where: { id: row.id },
        });
        if (fresh.status === MediaUploadStatus.ATTACHED) {
          throw new AppError(
            409,
            "UPLOAD_IN_USE",
            "This image is attached to a message.",
          );
        }
        if (
          fresh.status === MediaUploadStatus.PENDING_UPLOAD ||
          fresh.status === MediaUploadStatus.UPLOADED
        ) {
          await tx.mediaUpload.update({
            where: { id: row.id },
            data: {
              status: MediaUploadStatus.CLEANUP_PENDING,
              cleanupReason: "DISCARDED",
              nextCleanupAt: now(),
            },
          });
        }
        // CLEANUP_PENDING / DELETED: already on its way out (idempotent).
      });
    },
  };
}
