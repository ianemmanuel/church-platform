"use server";

import { auth } from "@clerk/nextjs/server";
import type { AdminPlanDetail } from "@repo/types";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ApiRequestError, apiSend } from "@/lib/api";

/** Server Actions for reading plans. The API authorizes every one. */
export type PlanActionResult =
  | { ok: true; data: AdminPlanDetail }
  | { ok: false; code: string; message: string };

const reference = z.object({
  book: z.string().max(8),
  chapter: z.number(),
  verseStart: z.number().nullable(),
  verseEnd: z.number().nullable(),
});
const fields = z.object({
  title: z.string().max(400),
  description: z.string().max(10_000),
  days: z
    .array(
      z.object({
        title: z.string().max(400),
        reflection: z.string().max(5000),
        sermonId: z.uuid().nullable(),
        references: z.array(reference).max(50),
      }),
    )
    .max(366),
});
export type PlanFieldsInput = z.infer<typeof fields>;

const version = z.number().int().min(1);
const invalid: PlanActionResult = {
  ok: false,
  code: "INVALID_FIELD",
  message: "Some values are not valid.",
};

async function send(
  method: "POST" | "PATCH",
  path: `/v1/admin/plans${string}`,
  body: unknown,
): Promise<PlanActionResult> {
  await auth.protect();
  const { getToken } = await auth();
  try {
    const data = await apiSend<AdminPlanDetail>(
      method,
      path,
      await getToken(),
      body,
    );
    revalidatePath("/plans");
    return { ok: true, data };
  } catch (error) {
    return error instanceof ApiRequestError
      ? { ok: false, code: error.code, message: error.message }
      : { ok: false, code: "UNEXPECTED_ERROR", message: "Something failed." };
  }
}

export async function createPlanAction(
  input: PlanFieldsInput,
): Promise<PlanActionResult> {
  await auth.protect();
  const parsed = fields.safeParse(input);
  if (!parsed.success) return invalid;
  return send("POST", "/v1/admin/plans", parsed.data);
}

export async function savePlanAction(
  planId: string,
  expectedVersion: number,
  input: PlanFieldsInput,
): Promise<PlanActionResult> {
  await auth.protect();
  const parsed = fields.safeParse(input);
  if (
    !parsed.success ||
    !z.uuid().safeParse(planId).success ||
    !version.safeParse(expectedVersion).success
  ) {
    return invalid;
  }
  return send("PATCH", `/v1/admin/plans/${planId}`, {
    expectedVersion,
    ...parsed.data,
  });
}

export async function transitionPlanAction(
  planId: string,
  expectedVersion: number,
  action: string,
): Promise<PlanActionResult> {
  await auth.protect();
  if (
    !z.uuid().safeParse(planId).success ||
    !version.safeParse(expectedVersion).success ||
    !["publish", "unpublish", "archive"].includes(action)
  ) {
    return invalid;
  }
  return send("POST", `/v1/admin/plans/${planId}/actions/${action}`, {
    expectedVersion,
  });
}
