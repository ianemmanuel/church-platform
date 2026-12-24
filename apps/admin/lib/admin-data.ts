import "server-only";
import { auth } from "@clerk/nextjs/server";
import { cache } from "react";
import { ApiRequestError, apiGet } from "@/lib/api";

export type Loaded<T> =
  { ok: true; data: T } | { ok: false; status: number; code: string };

/**
 * The API counts a request against its failed-sign-in limit (10 per address)
 * until the response is sent, and every page here is loaded from this one
 * server. Without a cap, an overview or two at once would be refused.
 */
const MAX_IN_FLIGHT = 4;
let inFlight = 0;
const waiting: (() => void)[] = [];

async function inTurn<T>(work: () => Promise<T>): Promise<T> {
  if (inFlight < MAX_IN_FLIGHT) inFlight += 1;
  // A finished request hands its place straight to the next one.
  else await new Promise<void>((resolve) => waiting.push(resolve));
  try {
    return await work();
  } finally {
    const next = waiting.shift();
    if (next === undefined) inFlight -= 1;
    else next();
  }
}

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
    return { ok: true, data: await inTurn(() => apiGet<unknown>(path, token)) };
  } catch (error) {
    if (error instanceof ApiRequestError) {
      return { ok: false, status: error.status, code: error.code };
    }
    throw error;
  }
});
