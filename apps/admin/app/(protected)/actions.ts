"use server";

import { auth } from "@clerk/nextjs/server";
import type { InvitationCreatedResponse } from "@repo/types";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ApiRequestError, apiSend } from "@/lib/api";

/**
 * Server Actions for the administration UI. Each one is a public POST
 * endpoint: it requires a signed-in privileged session, then forwards the
 * request with that session's token. The API decides whether the caller may
 * do it; nothing here grants or checks authority.
 */
type Section =
  "/pastor" | "/contributors" | "/users" | `/contributors/${string}`;

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const field = (form: FormData, name: string): string => {
  const value = form.get(name);
  return typeof value === "string" ? value.trim() : "";
};

/** Fixed destinations only (no open redirects). */
const sectionOf = (form: FormData): Section => {
  const value = field(form, "section");
  return value === "/pastor" || value === "/users" ? value : "/contributors";
};

/** The page of the Contributor the form names, else the list. */
const contributorPage = (form: FormData): Section => {
  const id = field(form, "membershipId");
  return UUID.test(id) ? `/contributors/${id}` : "/contributors";
};

const nameOf = (form: FormData) => ({
  firstName: field(form, "firstName"),
  lastName: field(form, "lastName"),
});

async function send(
  section: Section,
  method: "POST" | "PUT",
  path: `/${string}`,
  body: unknown,
  notice: (result: unknown) => string,
): Promise<never> {
  await auth.protect();
  const { getToken } = await auth();
  let target: string;
  try {
    const result = await apiSend<unknown>(method, path, await getToken(), body);
    target = `${section}?notice=${notice(result)}`;
  } catch (error) {
    const code =
      error instanceof ApiRequestError ? error.code : "UNEXPECTED_ERROR";
    target = `${section}?error=${encodeURIComponent(code)}`;
  }
  revalidatePath(section);
  redirect(target);
}

const invitationNotice = (result: unknown) => {
  const status = (result as InvitationCreatedResponse).status;
  return status === "pending"
    ? "invitation-sent"
    : status === "account-exists"
      ? "account-exists"
      : status === "rejected"
        ? "invitation-rejected"
        : status === "clerk-unavailable"
          ? "clerk-unavailable"
          : "invitation-unconfirmed";
};

export async function invitePastorAction(form: FormData) {
  await auth.protect();
  await send(
    "/pastor",
    "POST",
    "/v1/admin/pastor/invitations",
    {
      ...nameOf(form),
      email: field(form, "email"),
      replaceActive: form.get("replaceActive") === "on",
    },
    invitationNotice,
  );
}

export async function appointPastorAction(form: FormData) {
  await auth.protect();
  await send(
    "/pastor",
    "POST",
    "/v1/admin/pastor/appointments",
    {
      userId: field(form, "userId"),
      replaceActive: form.get("replaceActive") === "on",
    },
    () => "pastor-appointed",
  );
}

export async function endPastorAction() {
  await auth.protect();
  await send(
    "/pastor",
    "POST",
    "/v1/admin/pastor/end",
    {},
    () => "pastor-ended",
  );
}

export async function setPastorPermissionsAction(form: FormData) {
  await auth.protect();
  await send(
    "/pastor",
    "PUT",
    "/v1/admin/pastor/permissions",
    {
      permissions: form
        .getAll("permissions")
        .filter((v) => typeof v === "string"),
    },
    () => "permissions-saved",
  );
}

export async function revokeInvitationAction(form: FormData) {
  await auth.protect();
  const id = encodeURIComponent(field(form, "invitationId"));
  await send(
    sectionOf(form),
    "POST",
    `/v1/admin/invitations/${id}/revoke`,
    {},
    () => "invitation-revoked",
  );
}

export async function inviteContributorAction(form: FormData) {
  await auth.protect();
  await send(
    "/contributors",
    "POST",
    "/v1/admin/contributors/invitations",
    { ...nameOf(form), email: field(form, "email") },
    invitationNotice,
  );
}

export async function setContributorStatusAction(form: FormData) {
  await auth.protect();
  const id = encodeURIComponent(field(form, "membershipId"));
  await send(
    contributorPage(form),
    "POST",
    `/v1/admin/contributors/${id}/status`,
    { status: field(form, "status") },
    () => "status-saved",
  );
}

export async function setContributorPermissionsAction(form: FormData) {
  await auth.protect();
  const id = encodeURIComponent(field(form, "membershipId"));
  await send(
    contributorPage(form),
    "PUT",
    `/v1/admin/contributors/${id}/permissions`,
    {
      permissions: form
        .getAll("permissions")
        .filter((v) => typeof v === "string"),
    },
    () => "permissions-saved",
  );
}

/** The Pastor's form names no membership; a Contributor's does. */
export async function setOfficialNameAction(form: FormData) {
  await auth.protect();
  const id = encodeURIComponent(field(form, "userId"));
  await send(
    form.has("membershipId") ? contributorPage(form) : "/pastor",
    "PUT",
    `/v1/admin/users/${id}/name`,
    nameOf(form),
    () => "name-saved",
  );
}

export async function setUserStatusAction(form: FormData) {
  await auth.protect();
  const id = encodeURIComponent(field(form, "userId"));
  await send(
    "/users",
    "POST",
    `/v1/admin/users/${id}/status`,
    { status: field(form, "status") },
    () => "status-saved",
  );
}

export async function addContributorAction(form: FormData) {
  await auth.protect();
  const id = encodeURIComponent(field(form, "userId"));
  await send(
    "/users",
    "POST",
    `/v1/admin/users/${id}/contributor`,
    {},
    () => "contributor-added",
  );
}
