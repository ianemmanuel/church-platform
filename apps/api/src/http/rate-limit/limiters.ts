import type { Request, RequestHandler } from "express";
import { rateLimit, type Options } from "express-rate-limit";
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
}

export interface RateLimiters {
  global: RequestHandler;
  publicRoutes: RequestHandler;
  adminRoutes: RequestHandler;
  publicAuthFailures: RequestHandler;
  adminAuthFailures: RequestHandler;
  publicIdentity: RequestHandler;
  adminIdentity: RequestHandler;
  contentRoutes: RequestHandler;
  memberWrite: RequestHandler;
  commentWrite: RequestHandler;
  engagement: RequestHandler;
  publicWebhook: RequestHandler;
  adminWebhook: RequestHandler;
}

const MINUTE = 60_000;

/** Shared options: draft-8 headers, our 429 envelope. */
const common: Partial<Options> = {
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: (_req, _res, next) => {
    next(
      new AppError(
        429,
        "RATE_LIMITED",
        "Too many requests. Please try again later.",
      ),
    );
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

/** Counts only 401 responses (failed authentication). */
const failedAuthOnly: Partial<Options> = {
  skipSuccessfulRequests: true,
  requestWasSuccessful: (_req, res) => res.statusCode !== 401,
};

/**
 * Layering on a protected route:
 *   global (IP) → route family (IP) → failed auth (IP, 401s only)
 *   → authentication → verified identity (issuer + subject).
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
    publicAuthFailures: rateLimit({
      ...common,
      ...failedAuthOnly,
      identifier: "public-auth-failures",
      windowMs: 15 * MINUTE,
      limit: settings.publicAuthFailuresPer15Minutes,
    }),
    adminAuthFailures: rateLimit({
      ...common,
      ...failedAuthOnly,
      identifier: "admin-auth-failures",
      windowMs: 15 * MINUTE,
      limit: settings.adminAuthFailuresPer15Minutes,
    }),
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
    publicWebhook: perIp("public-webhook", MINUTE, settings.webhookPerMinute),
    adminWebhook: perIp("admin-webhook", MINUTE, settings.webhookPerMinute),
  };
}
