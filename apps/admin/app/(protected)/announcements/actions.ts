"use server";

import { auth } from "@clerk/nextjs/server";
import type { AdminAnnouncement } from "@repo/types";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ApiRequestError, apiSend } from "@/lib/api";

/** Server Actions for announcements. The API authorizes every one. */
export type AnnouncementActionResult =
  { ok: true; data: AdminAnnouncement } | { ok: false; message: string };

const fields = z.object({
  title: z.string().max(400),
  body: z.string().max(20_000),
  publishAt: z.iso.datetime().nullable(),
  expiresAt: z.iso.datetime().nullable(),
});
export type AnnouncementFieldsInput = z.infer<typeof fields>;

const version = z.number().int().min(1);
const invalid: AnnouncementActionResult = {
  ok: false,
  message: "Some values are not valid.",
};

async function send(
  method: "POST" | "PATCH",
  path: `/v1/admin/announcements${string}`,
  body: unknown,
): Promise<AnnouncementActionResult> {
  await auth.protect();
  const { getToken } = await auth();
  try {
    const data = await apiSend<AdminAnnouncement>(
      method,
      path,
      await getToken(),
      body,
    );
    revalidatePath("/announcements");
    return { ok: true, data };
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof ApiRequestError ? error.message : "Something failed.",
    };
  }
}

export async function createAnnouncementAction(
  input: AnnouncementFieldsInput,
): Promise<AnnouncementActionResult> {
  await auth.protect();
  const parsed = fields.safeParse(input);
  if (!parsed.success) return invalid;
  return send("POST", "/v1/admin/announcements", parsed.data);
}

export async function saveAnnouncementAction(
  id: string,
  expectedVersion: number,
  input: AnnouncementFieldsInput,
): Promise<AnnouncementActionResult> {
  await auth.protect();
  const parsed = fields.safeParse(input);
  if (
    !parsed.success ||
    !z.uuid().safeParse(id).success ||
    !version.safeParse(expectedVersion).success
  ) {
    return invalid;
  }
  return send("PATCH", `/v1/admin/announcements/${id}`, {
    expectedVersion,
    ...parsed.data,
  });
}

export async function transitionAnnouncementAction(
  id: string,
  expectedVersion: number,
  action: string,
): Promise<AnnouncementActionResult> {
  await auth.protect();
  if (
    !z.uuid().safeParse(id).success ||
    !version.safeParse(expectedVersion).success ||
    !["publish", "archive"].includes(action)
  ) {
    return invalid;
  }
  return send("POST", `/v1/admin/announcements/${id}/actions/${action}`, {
    expectedVersion,
  });
}
