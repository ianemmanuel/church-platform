"use server";

import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { ApiRequestError, apiSend } from "@/lib/api";

/** Moderation forms. The API authorizes every one. */
async function send(
  method: "POST" | "DELETE",
  path: `/v1/admin/${string}`,
  body: unknown,
  notice: string,
): Promise<never> {
  await auth.protect();
  const { getToken } = await auth();
  let target = `/comments?notice=${notice}`;
  try {
    await apiSend(method, path, await getToken(), body);
  } catch (error) {
    const code =
      error instanceof ApiRequestError ? error.code : "UNEXPECTED_ERROR";
    target = `/comments?error=${encodeURIComponent(code)}`;
  }
  revalidatePath("/comments");
  redirect(target);
}

const id = z.uuid();
const text = (form: FormData, name: string): string => {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
};

export async function moderateAction(form: FormData) {
  await auth.protect();
  const comment = id.parse(text(form, "commentId"));
  const action = z
    .enum(["hide", "restore", "remove", "dismiss"])
    .parse(text(form, "action"));
  await send(
    "POST",
    `/v1/admin/comments/${comment}/actions/${action}`,
    {},
    "comment-updated",
  );
}

export async function restrictAction(form: FormData) {
  await auth.protect();
  await send(
    "POST",
    "/v1/admin/comments/restrictions",
    { userId: id.parse(text(form, "userId")) },
    "restriction-added",
  );
}

export async function liftAction(form: FormData) {
  await auth.protect();
  const user = id.parse(text(form, "userId"));
  await send(
    "DELETE",
    `/v1/admin/comments/restrictions/${user}`,
    {},
    "restriction-lifted",
  );
}

export async function suspendAccountAction(form: FormData) {
  await auth.protect();
  const user = id.parse(text(form, "userId"));
  await send(
    "POST",
    `/v1/admin/users/${user}/status`,
    { status: "SUSPENDED" },
    "status-saved",
  );
}
