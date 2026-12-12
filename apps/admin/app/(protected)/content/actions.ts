"use server";

import { auth } from "@clerk/nextjs/server";
import type {
  MessageDetail,
  UploadIntentResponse,
  UploadStatusResponse,
} from "@repo/types";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ApiRequestError, apiSend } from "@/lib/api";

/**
 * Server Actions for content. Each is a POST endpoint that Next.js protects
 * against cross-site requests (Origin check); each also requires a signed-in
 * privileged session and forwards the request with that session's token.
 * The API decides whether the caller may do anything: nothing here grants
 * authority. Arguments are re-validated for SHAPE only.
 *
 * The browser never receives the API token. Uploaded file bytes never pass
 * through these actions either: the browser sends them straight to storage
 * with the one-time authorization returned by `startUpload`.
 */
export type ActionResult<T> =
  { ok: true; data: T } | { ok: false; code: string };

async function run<T>(
  method: "POST" | "PATCH" | "DELETE",
  path: `/${string}`,
  body: unknown,
): Promise<ActionResult<T>> {
  await auth.protect();
  const { getToken } = await auth();
  try {
    const data = await apiSend<T>(method, path, await getToken(), body);
    return { ok: true, data };
  } catch (error) {
    return {
      ok: false,
      code: error instanceof ApiRequestError ? error.code : "UNEXPECTED_ERROR",
    };
  }
}

const id = z.uuid();
const fields = z.object({
  title: z.string().max(400),
  excerpt: z.string().max(1000),
  body: z.string().max(200_000),
  coverAlt: z.string().max(400).nullable(),
  coverMediaId: z.uuid().nullable(),
  scripture: z
    .array(
      z.object({
        book: z.string().max(8),
        chapter: z.number(),
        verseStart: z.number().nullable(),
        verseEnd: z.number().nullable(),
      }),
    )
    .max(50),
  topics: z.array(z.string().max(100)).max(20),
});
export type MessageFieldsInput = z.infer<typeof fields>;

const ACTIONS = [
  "submit",
  "withdraw",
  "requestChanges",
  "approve",
  "publish",
  "unpublish",
  "archive",
  "restore",
] as const;

const invalid = { ok: false, code: "INVALID_FIELD" } as const;

export async function createMessageAction(
  input: MessageFieldsInput,
): Promise<ActionResult<MessageDetail>> {
  await auth.protect();
  const parsed = fields.safeParse(input);
  if (!parsed.success) return invalid;
  const result = await run<MessageDetail>(
    "POST",
    "/v1/admin/content/messages",
    parsed.data,
  );
  if (result.ok) revalidatePath("/content");
  return result;
}

export async function saveMessageAction(
  messageId: string,
  expectedVersion: number,
  input: MessageFieldsInput,
): Promise<ActionResult<MessageDetail>> {
  await auth.protect();
  const parsed = fields.safeParse(input);
  if (!parsed.success || !id.safeParse(messageId).success) return invalid;
  if (!Number.isInteger(expectedVersion) || expectedVersion < 1) return invalid;
  const result = await run<MessageDetail>(
    "PATCH",
    `/v1/admin/content/messages/${messageId}`,
    { expectedVersion, ...parsed.data },
  );
  if (result.ok) revalidatePath("/content");
  return result;
}

export async function transitionMessageAction(
  messageId: string,
  expectedVersion: number,
  action: string,
  note?: string,
): Promise<ActionResult<MessageDetail>> {
  await auth.protect();
  if (
    !id.safeParse(messageId).success ||
    !Number.isInteger(expectedVersion) ||
    !(ACTIONS as readonly string[]).includes(action) ||
    (note !== undefined && note.length > 2000)
  ) {
    return invalid;
  }
  const result = await run<MessageDetail>(
    "POST",
    `/v1/admin/content/messages/${messageId}/actions/${action}`,
    { expectedVersion, ...(note === undefined ? {} : { note }) },
  );
  if (result.ok) revalidatePath("/content");
  return result;
}

const intent = z.object({
  contentType: z.string().max(100),
  fileName: z.string().max(255),
  size: z.number().int(),
});

/** Step 1 of an upload: the API authorizes ONE server-chosen path. */
export async function startUploadAction(
  input: z.infer<typeof intent>,
): Promise<ActionResult<UploadIntentResponse>> {
  await auth.protect();
  const parsed = intent.safeParse(input);
  if (!parsed.success) return invalid;
  return run<UploadIntentResponse>(
    "POST",
    "/v1/admin/content/uploads",
    parsed.data,
  );
}

/** Step 3: the API checks what actually arrived in storage. */
export async function finishUploadAction(
  uploadId: string,
): Promise<ActionResult<UploadStatusResponse>> {
  await auth.protect();
  if (!id.safeParse(uploadId).success) return invalid;
  return run<UploadStatusResponse>(
    "POST",
    `/v1/admin/content/uploads/${uploadId}/finalize`,
    {},
  );
}

/** Drops an upload that was never attached (it is removed by cleanup). */
export async function discardUploadAction(
  uploadId: string,
): Promise<ActionResult<unknown>> {
  await auth.protect();
  if (!id.safeParse(uploadId).success) return invalid;
  return run<unknown>("DELETE", `/v1/admin/content/uploads/${uploadId}`, {});
}
