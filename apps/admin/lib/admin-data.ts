import "server-only";
import { auth } from "@clerk/nextjs/server";
import { cache } from "react";
import { ApiRequestError, apiGet } from "@/lib/api";

export type Loaded<T> =
  { ok: true; data: T } | { ok: false; status: number; code: string };

/**
 * Loads privileged data with the signed-in session's token. A 403 from the
 * API means this account is not authorized: pages show that, and never
 * decide access themselves.
 */
export const loadAdmin = <T>(path: `/v1/admin/${string}`): Promise<Loaded<T>> =>
  load(path) as Promise<Loaded<T>>;

/** One request per path and render: the layout and its page share it. */
const load = cache(async (path: `/v1/admin/${string}`) => {
  const { getToken } = await auth();
  try {
    const token = await getToken();
    return { ok: true, data: await apiGet<unknown>(path, token) };
  } catch (error) {
    if (error instanceof ApiRequestError) {
      return { ok: false, status: error.status, code: error.code };
    }
    throw error;
  }
});
