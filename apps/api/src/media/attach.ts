import { MediaPurpose, MediaUploadStatus, type Prisma } from "@repo/db";
import { AppError } from "../http/errors.js";
import { lock, LockKeys } from "../infrastructure/advisory-locks.js";

/**
 * Binds a verified upload to a message as its cover. Runs inside the
 * caller's transaction, AFTER the message lock (lock order: message → media).
 *
 * Rules (each one answers a scenario of the upload design):
 *   - the media must be UPLOADED by THIS caller (nobody attaches another
 *     person's upload), purpose MESSAGE_COVER, not yet bound to any message;
 *   - or it is already ATTACHED to THIS very message (re-selecting an earlier
 *     cover is fine);
 *   - an upload bound to one message can never be attached to another;
 *   - anything else (pending, scheduled for removal, deleted, unknown) is
 *     refused with the same answer, so ids cannot be probed.
 */
export async function attachCover(
  tx: Prisma.TransactionClient,
  params: { actorUserId: string; messageId: string; mediaId: string },
): Promise<void> {
  const refuse = () =>
    new AppError(
      400,
      "COVER_NOT_AVAILABLE",
      "That image cannot be used. Upload it again.",
    );

  await lock(tx, LockKeys.media(params.mediaId));
  const media = await tx.mediaUpload.findUnique({
    where: { id: params.mediaId },
  });
  if (media === null || media.purpose !== MediaPurpose.MESSAGE_COVER) {
    throw refuse();
  }

  if (media.status === MediaUploadStatus.UPLOADED) {
    if (media.uploaderId !== params.actorUserId || media.messageId !== null) {
      throw refuse();
    }
    await tx.mediaUpload.update({
      where: { id: media.id },
      data: {
        status: MediaUploadStatus.ATTACHED,
        messageId: params.messageId,
        attachedAt: new Date(),
      },
    });
    return;
  }
  if (
    media.status === MediaUploadStatus.ATTACHED &&
    media.messageId === params.messageId
  ) {
    // Touch updatedAt so the unreferenced-media grace period restarts.
    await tx.mediaUpload.update({
      where: { id: media.id },
      data: { attachedAt: media.attachedAt ?? new Date() },
    });
    return;
  }
  throw refuse();
}
