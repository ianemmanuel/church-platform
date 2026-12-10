import "server-only";
import { auth } from "@clerk/nextjs/server";
import { ApiRequestError, apiGet } from "@/lib/api";

export type Loaded<T> =
  { ok: true; data: T } | { ok: false; status: number; code: string };

/**
 * Loads privileged data with the signed-in session's token. A 403 from the
 * API means this account is not authorized: pages show that, and never
 * decide access themselves.
 */
export async function loadAdmin<T>(
  path: `/v1/admin/${string}`,
): Promise<Loaded<T>> {
  const { getToken } = await auth();
  try {
    return { ok: true, data: await apiGet<T>(path, await getToken()) };
  } catch (error) {
    if (error instanceof ApiRequestError) {
      return { ok: false, status: error.status, code: error.code };
    }
    throw error;
  }
}
