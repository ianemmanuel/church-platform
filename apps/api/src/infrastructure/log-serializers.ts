/**
 * What a log record may say about a request or an error.
 *
 * Query strings carry search words (including a member's private note
 * searches), so only the PATH is logged. Headers are an allowlist. Engagement
 * records are anonymous, so they carry no address or user agent either.
 */
import { pino, type SerializedError } from "pino";

const HEADERS = ["content-type", "content-length", "user-agent"];
// Recorded as present, never with their values.
const CREDENTIALS = ["authorization", "cookie"];
const ENGAGEMENT = /^\/v1\/content\/messages\/[^/]+\/engagement\/?$/i;

interface SerializedRequest {
  id?: unknown;
  method?: string;
  url?: string;
  headers?: Record<string, unknown>;
  remoteAddress?: string;
  remotePort?: number;
}

export function requestForLog(req: SerializedRequest) {
  const path = (req.url ?? "").split(/[?#]/, 1)[0] ?? "";
  const anonymous = ENGAGEMENT.test(path);
  const headers: Record<string, unknown> = {};
  for (const name of HEADERS) {
    const value = req.headers?.[name];
    if (value === undefined || (anonymous && name === "user-agent")) continue;
    headers[name] = value;
  }
  for (const name of CREDENTIALS) {
    if (req.headers?.[name] !== undefined) headers[name] = "[redacted]";
  }
  return {
    id: req.id,
    method: req.method,
    url: path,
    headers,
    ...(anonymous
      ? {}
      : { remoteAddress: req.remoteAddress, remotePort: req.remotePort }),
  };
}

// Database errors can quote the submitted values or the failing row.
const DATABASE_ERROR = /prisma|driveradapter|databaseerror|^error$/i;

/**
 * Keeps type, code and stack frames. The message is dropped for database
 * errors, and attached data (body, meta, detail, cause) is never logged.
 */
export function errorForLog(error: SerializedError | undefined) {
  if (error === undefined || typeof error !== "object") return error;
  const { type, message, stack, code } = error as SerializedError & {
    code?: unknown;
  };
  const database = DATABASE_ERROR.test(type ?? "");
  const frames = (stack ?? "")
    .replace(message ?? "", "")
    .split("\n")
    .filter((line) => /^\s+at /.test(line));
  return {
    type,
    ...(typeof code === "string" ? { code } : {}),
    ...(database ? {} : { message }),
    stack: frames.join("\n"),
  };
}

/** For `logger.x({ err })` outside a request. */
export const rawErrorForLog = (error: unknown) =>
  errorForLog(
    error instanceof Error ? pino.stdSerializers.err(error) : undefined,
  ) ?? { type: typeof error };
