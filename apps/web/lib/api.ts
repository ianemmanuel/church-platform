import type { ApiErrorResponse } from "@repo/types";

/**
 * Minimal typed client for the central Express API.
 *
 * The caller passes the session token of THIS app's Clerk instance (from
 * `auth().getToken()` on the server or `useAuth().getToken()` in the browser).
 * The token is sent only as an Authorization bearer header: never in the URL,
 * never stored by this module.
 */
export class ApiRequestError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId: string | undefined;

  constructor(
    status: number,
    code: string,
    message: string,
    requestId?: string,
  ) {
    super(message);
    this.name = "ApiRequestError";
    this.status = status;
    this.code = code;
    this.requestId = requestId;
  }
}

function apiBaseUrl(): string {
  const url = process.env["NEXT_PUBLIC_API_URL"];
  if (url === undefined || url === "") {
    throw new Error("NEXT_PUBLIC_API_URL is not configured");
  }
  return url.replace(/\/+$/, "");
}

function isApiErrorResponse(value: unknown): value is ApiErrorResponse {
  return (
    typeof value === "object" &&
    value !== null &&
    "error" in value &&
    typeof value.error === "object" &&
    value.error !== null &&
    "code" in value.error &&
    typeof value.error.code === "string"
  );
}

/** A public read from the browser: no token, never cached. */
export async function apiGetPublic<T>(path: `/v1/content/${string}`) {
  let response: Response;
  try {
    response = await fetch(`${apiBaseUrl()}${path}`, {
      headers: { Accept: "application/json" },
      cache: "no-store",
    });
  } catch {
    throw new ApiRequestError(
      0,
      "NETWORK_ERROR",
      "The API could not be reached.",
    );
  }
  if (!response.ok) {
    throw new ApiRequestError(
      response.status,
      "UNEXPECTED_RESPONSE",
      `API responded with ${response.status}.`,
    );
  }
  return (await response.json()) as T;
}

export async function apiGet<T>(
  path: `/${string}`,
  token: string | null,
): Promise<T> {
  if (token === null) {
    throw new ApiRequestError(401, "UNAUTHENTICATED", "Not signed in.");
  }

  let response: Response;
  try {
    response = await fetch(`${apiBaseUrl()}${path}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      cache: "no-store",
    });
  } catch {
    throw new ApiRequestError(
      0,
      "NETWORK_ERROR",
      "The API could not be reached.",
    );
  }

  const body: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    if (isApiErrorResponse(body)) {
      throw new ApiRequestError(
        response.status,
        body.error.code,
        body.error.message,
        body.error.requestId,
      );
    }
    throw new ApiRequestError(
      response.status,
      "UNEXPECTED_RESPONSE",
      `API responded with ${response.status}.`,
    );
  }
  return body as T;
}

/**
 * Sends a mutation to the API. The API authorizes it from its own records;
 * nothing here (or in the UI that calls it) decides access.
 */
export async function apiSend<T>(
  method: "POST" | "PUT" | "PATCH" | "DELETE",
  path: `/${string}`,
  token: string | null,
  body?: unknown,
): Promise<T> {
  if (token === null) {
    throw new ApiRequestError(401, "UNAUTHENTICATED", "Not signed in.");
  }
  let response: Response;
  try {
    response = await fetch(`${apiBaseUrl()}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body ?? {}),
      cache: "no-store",
    });
  } catch {
    throw new ApiRequestError(
      0,
      "NETWORK_ERROR",
      "The API could not be reached.",
    );
  }
  const parsed: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    if (isApiErrorResponse(parsed)) {
      throw new ApiRequestError(
        response.status,
        parsed.error.code,
        parsed.error.message,
        parsed.error.requestId,
      );
    }
    throw new ApiRequestError(
      response.status,
      "UNEXPECTED_RESPONSE",
      `API responded with ${response.status}.`,
    );
  }
  return parsed as T;
}
