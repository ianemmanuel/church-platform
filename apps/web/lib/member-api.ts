"use client";

/**
 * The browser's calls to the member API, with this app's Clerk session token.
 * The API decides who the member is; nothing here sends a user id.
 */
import { useAuth } from "@clerk/nextjs";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiRequestError, apiGet, apiSend } from "@/lib/api";
import { memberMessage } from "@/lib/member-messages";

export type Resource<T> =
  | { status: "loading" }
  | { status: "signed-out" }
  | { status: "error"; code: string; message: string }
  | { status: "ready"; data: T };

const failure = (error: unknown) => {
  const code =
    error instanceof ApiRequestError ? error.code : "UNEXPECTED_ERROR";
  return { code, message: memberMessage(code, error) };
};

/** Loads one member resource; `send` performs a change. */
export function useMemberResource<T>(path: `/v1/public/${string}` | null) {
  const { isLoaded, isSignedIn, userId, getToken } = useAuth();
  // Tagged with its owner: after an account switch in the same tab, the
  // previous member's data is never shown, not even while loading.
  const [state, setState] = useState<
    Resource<T> & { owner?: string; path?: string }
  >({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  // Clerk hands out a new function on each render: keep it out of the effect.
  const token = useRef(getToken);
  useEffect(() => {
    token.current = getToken;
  });

  useEffect(() => {
    if (!isLoaded || !isSignedIn || path === null) return;
    let stale = false;
    void (async () => {
      try {
        const data = await apiGet<T>(path, await token.current());
        if (!stale) {
          setState({ status: "ready", data, owner: userId, path });
        }
      } catch (error) {
        if (!stale) {
          // A failed background refresh keeps what this member already sees.
          setState((previous) =>
            previous.status === "ready" &&
            previous.owner === userId &&
            previous.path === path
              ? previous
              : { status: "error", ...failure(error), owner: userId, path },
          );
        }
      }
    })();
    return () => {
      stale = true;
    };
  }, [isLoaded, isSignedIn, userId, path, attempt]);

  const reload = useCallback(() => {
    setState({ status: "loading" });
    setAttempt((n) => n + 1);
  }, []);

  /** Fetches again while the current data stays on screen, forms included. */
  const refresh = useCallback(() => setAttempt((n) => n + 1), []);

  const setData = useCallback(
    (data: T) =>
      setState({
        status: "ready",
        data,
        ...(userId ? { owner: userId } : {}),
        ...(path ? { path } : {}),
      }),
    [userId, path],
  );

  const resource: Resource<T> =
    isLoaded && !isSignedIn
      ? { status: "signed-out" }
      : state.status !== "loading" && state.owner !== userId
        ? { status: "loading" }
        : state;
  return { resource, reload, refresh, setData };
}

/** One change at a time, with the failure kept for display. */
export function useMemberAction() {
  const { getToken } = useAuth();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);

  const run = useCallback(
    async <T>(
      method: "POST" | "PUT" | "PATCH" | "DELETE",
      path: `/v1/public/${string}`,
      body?: unknown,
    ): Promise<{ data: T } | null> => {
      setPending(true);
      setError(null);
      setErrorCode(null);
      try {
        return {
          data: await apiSend<T>(method, path, await getToken(), body),
        };
      } catch (caught) {
        const failed = failure(caught);
        setError(failed.message);
        setErrorCode(failed.code);
        return null;
      } finally {
        setPending(false);
      }
    },
    [getToken],
  );

  return { run, pending, error, errorCode, setError };
}
