import type { ErrorRequestHandler, Request, RequestHandler } from "express";
import { ipKeyGenerator, rateLimit, type Options } from "express-rate-limit";
import { AppError } from "../errors.js";

/**
 * Rate-limit policies, built entirely from express-rate-limit with its
 * built-in MemoryStore (one per limiter).
 *
 * Counters are per API process: they reset on restart and are NOT shared
 * between instances. That is sufficient for the single API instance we run;
 * a shared store (express-rate-limit supports several) is needed before
 * scaling horizontally.
 */
export interface RateLimitSettings {
  globalPerMinute: number;
  publicPerMinute: number;
  adminPerMinute: number;
  publicAuthFailuresPer15Minutes: number;
  adminAuthFailuresPer15Minutes: number;
  publicIdentityPerMinute: number;
  adminIdentityPerMinute: number;
  webhookPerMinute: number;
  /** Unauthenticated public reading routes (per IP). */
  contentPerMinute: number;
  /** Changes a member makes to their own data (per identity). */
  memberWritePerMinute: number;
  /** Comments posted, edited or reported (per identity). */
  commentWritePerMinute: number;
  /** Anonymous engagement records (per IP). */
  engagementPerMinute: number;
  /** Reads of other members' directory entries (per identity). */
  directoryReadPerMinute: number;
}

export interface RateLimiters {
  global: RequestHandler;
  publicRoutes: RequestHandler;
  adminRoutes: RequestHandler;
  publicAuthFailures: FailedAuthLimiter;
  adminAuthFailures: FailedAuthLimiter;
  publicIdentity: RequestHandler;
  adminIdentity: RequestHandler;
  contentRoutes: RequestHandler;
  memberWrite: RequestHandler;
  directoryRead: RequestHandler;
  commentWrite: RequestHandler;
  engagement: RequestHandler;
  publicWebhook: RequestHandler;
  adminWebhook: RequestHandler;
}

const MINUTE = 60_000;

const tooManyRequests = () =>
  new AppError(
    429,
    "RATE_LIMITED",
    "Too many requests. Please try again later.",
  );

/** Shared options: draft-8 headers, our 429 envelope. */
const common: Partial<Options> = {
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: (_req, _res, next) => {
    next(tooManyRequests());
  },
  // The client IP is req.ip as resolved under the configured `trust proxy`
  // (default: the TCP peer; X-Forwarded-For ignored). Its presence without
  // trust proxy is expected, not a misconfiguration to warn about.
  validate: { xForwardedForHeader: false },
};

/** Keyed by the VERIFIED identity; only mounted after requireAuthentication. */
function verifiedIdentityKey(req: Request): string {
  const identity = req.identity;
  if (identity === undefined) {
    throw new Error("Identity rate limiter mounted before authentication");
  }
  return `${identity.issuer}\n${identity.subject}`;
}

/**
 * A limit on FAILED authentication, per IP, in two halves around the token
 * check. Counting every request and giving successful ones back afterwards
 * would charge requests that are merely still in progress, so a busy staff
 * page could lock out a valid session.
 */
export interface FailedAuthLimiter {
  /** Before verification: refuses an address that has used up its failures. */
  block: RequestHandler;
  /** After verification: counts a 401, and only a 401. */
  count: ErrorRequestHandler;
}

function failedAuthLimiter(
  identifier: string,
  limit: number,
): FailedAuthLimiter {
  const key = (req: Request) => ipKeyGenerator(req.ip ?? "");
  const counter = rateLimit({
    ...common,
    identifier,
    windowMs: 15 * MINUTE,
    limit,
    keyGenerator: key,
  });
  return {
    block: (req, res, next) => {
      Promise.resolve(counter.getKey(key(req))).then((seen) => {
        if (seen === undefined || seen.totalHits < limit) {
          next();
          return;
        }
        const wait = (seen.resetTime?.getTime() ?? Date.now()) - Date.now();
        res.setHeader("Retry-After", Math.max(1, Math.ceil(wait / 1000)));
        next(tooManyRequests());
      }, next);
    },
    count: (error, req, res, next) => {
      if (!(error instanceof AppError) || error.statusCode !== 401) {
        next(error);
        return;
      }
      // Over the limit, the counter answers 429; otherwise the 401 stands.
      void counter(req, res, (limited?: unknown) => {
        next(limited ?? error);
      });
    },
  };
}

/**
 * Layering on a protected route:
 *   global (IP) → route family (IP) → failed-auth block (IP)
 *   → authentication (401s counted) → verified identity (issuer + subject).
 * Webhook routes are excluded from the global limit and use their own
 * per-route limit, so browsing traffic can never block Clerk's deliveries.
 */
export function createRateLimiters(settings: RateLimitSettings): RateLimiters {
  const perIp = (identifier: string, windowMs: number, limit: number) =>
    rateLimit({ ...common, identifier, windowMs, limit });

  return {
    global: perIp("global", MINUTE, settings.globalPerMinute),
    publicRoutes: perIp("public", MINUTE, settings.publicPerMinute),
    adminRoutes: perIp("admin", MINUTE, settings.adminPerMinute),
    publicAuthFailures: failedAuthLimiter(
      "public-auth-failures",
      settings.publicAuthFailuresPer15Minutes,
    ),
    adminAuthFailures: failedAuthLimiter(
      "admin-auth-failures",
      settings.adminAuthFailuresPer15Minutes,
    ),
    publicIdentity: rateLimit({
      ...common,
      identifier: "public-identity",
      windowMs: MINUTE,
      limit: settings.publicIdentityPerMinute,
      keyGenerator: verifiedIdentityKey,
    }),
    adminIdentity: rateLimit({
      ...common,
      identifier: "admin-identity",
      windowMs: MINUTE,
      limit: settings.adminIdentityPerMinute,
      keyGenerator: verifiedIdentityKey,
    }),
    contentRoutes: perIp("content", MINUTE, settings.contentPerMinute),
    engagement: perIp("engagement", MINUTE, settings.engagementPerMinute),
    commentWrite: rateLimit({
      ...common,
      identifier: "comment-write",
      windowMs: MINUTE,
      limit: settings.commentWritePerMinute,
      keyGenerator: verifiedIdentityKey,
    }),
    memberWrite: rateLimit({
      ...common,
      identifier: "member-write",
      windowMs: MINUTE,
      limit: settings.memberWritePerMinute,
      keyGenerator: verifiedIdentityKey,
    }),
    directoryRead: rateLimit({
      ...common,
      identifier: "directory-read",
      windowMs: MINUTE,
      limit: settings.directoryReadPerMinute,
      keyGenerator: verifiedIdentityKey,
    }),
    publicWebhook: perIp("public-webhook", MINUTE, settings.webhookPerMinute),
    adminWebhook: perIp("admin-webhook", MINUTE, settings.webhookPerMinute),
  };
}
