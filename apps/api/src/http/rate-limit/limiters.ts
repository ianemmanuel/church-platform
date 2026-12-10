import {
  ipKeyGenerator,
  MemoryStore,
  rateLimit,
  type IncrementResponse,
  type Options,
  type Store,
} from "express-rate-limit";
import type { Request, RequestHandler } from "express";
import type { Logger } from "../../infrastructure/logger.js";
import { AppError } from "../errors.js";

/**
 * What happens when the shared counter store fails:
 * - `fallback-to-memory`: keep limiting with per-process counters (public
 *   traffic stays available, limits become per instance);
 * - `fail-closed`: answer 503 (privileged traffic is never unthrottled).
 */
export type StoreFailureMode = "fallback-to-memory" | "fail-closed";

export interface RateLimitSettings {
  globalPerMinute: number;
  publicPerMinute: number;
  adminPerMinute: number;
  publicAuthFailuresPer15Minutes: number;
  adminAuthFailuresPer15Minutes: number;
  publicIdentityPerMinute: number;
  adminIdentityPerMinute: number;
}

/** Creates the counter store for one limiter (each limiter needs its own). */
export type RateLimitStoreFactory = (name: string) => Store;

export const memoryStoreFactory: RateLimitStoreFactory = () =>
  new MemoryStore();

const MINUTE = 60_000;

/** Wraps the shared store with the documented failure policy. */
class GuardedStore implements Store {
  readonly localKeys: boolean;
  readonly prefix: string;
  private readonly fallback = new MemoryStore();
  private lastFailureLogAt = 0;

  constructor(
    private readonly primary: Store,
    private readonly name: string,
    private readonly mode: StoreFailureMode,
    private readonly logger: Logger,
  ) {
    this.localKeys = primary.localKeys ?? false;
    this.prefix = primary.prefix ?? name;
  }

  async init(options: Options): Promise<void> {
    await this.primary.init?.(options);
    this.fallback.init(options);
  }

  private reportFailure(error: unknown): void {
    const now = Date.now();
    if (now - this.lastFailureLogAt >= 30_000) {
      this.lastFailureLogAt = now;
      this.logger.error(
        { err: error, limiter: this.name, mode: this.mode },
        "Rate-limit store unavailable",
      );
    }
  }

  async increment(key: string): Promise<IncrementResponse> {
    try {
      return await this.primary.increment(key);
    } catch (error) {
      this.reportFailure(error);
      if (this.mode === "fail-closed") {
        throw new AppError(
          503,
          "SERVICE_UNAVAILABLE",
          "The service is temporarily unavailable. Please try again shortly.",
        );
      }
      return this.fallback.increment(key);
    }
  }

  async decrement(key: string): Promise<void> {
    try {
      await this.primary.decrement(key);
    } catch {
      await this.fallback.decrement(key);
    }
  }

  async resetKey(key: string): Promise<void> {
    await this.fallback.resetKey(key);
    await this.primary.resetKey(key);
  }

  shutdown(): void {
    this.fallback.shutdown();
  }
}

/**
 * Client address as Express resolved it under the configured `trust proxy`
 * (by default the TCP peer: X-Forwarded-For is ignored). IPv6 addresses are
 * grouped by /56 so one host cannot rotate through its own address block.
 */
function clientIp(req: Request): string {
  return ipKeyGenerator(req.ip ?? req.socket.remoteAddress ?? "unknown", 56);
}

function verifiedSubject(req: Request): string {
  const identity = req.identity;
  if (identity === undefined) {
    // Wiring bug: identity limiters must follow requireAuthentication.
    throw new Error("Identity rate limiter used before authentication");
  }
  return `${identity.issuer}\n${identity.subject}`;
}

interface LimiterSpec {
  name: string;
  windowMs: number;
  limit: number;
  key: "ip" | "identity";
  failureMode: StoreFailureMode;
  /** Count only responses with this status (e.g. 401 for failed logins). */
  countOnlyStatus?: number;
}

export interface RateLimiters {
  global: RequestHandler;
  publicRoutes: RequestHandler;
  adminRoutes: RequestHandler;
  publicAuthFailures: RequestHandler;
  adminAuthFailures: RequestHandler;
  publicIdentity: RequestHandler;
  adminIdentity: RequestHandler;
}

/**
 * Builds the layered limiters. Ordering on a protected route:
 *   global (IP) → route family (IP) → failed-auth (IP, counts 401s only)
 *   → authentication → per verified identity (issuer + subject).
 * The per-identity layer is what keeps one signed-in user from using up
 * another's quota, including when many users reach the API through the same
 * Next.js server IP.
 */
export function createRateLimiters(
  settings: RateLimitSettings,
  createStore: RateLimitStoreFactory,
  logger: Logger,
): RateLimiters {
  const build = (spec: LimiterSpec): RequestHandler =>
    rateLimit({
      windowMs: spec.windowMs,
      limit: spec.limit,
      identifier: spec.name,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      store: new GuardedStore(
        createStore(spec.name),
        spec.name,
        spec.failureMode,
        logger,
      ),
      keyGenerator: spec.key === "ip" ? clientIp : verifiedSubject,
      ...(spec.countOnlyStatus === undefined
        ? {}
        : {
            skipSuccessfulRequests: true,
            requestWasSuccessful: (_req, res) =>
              res.statusCode !== spec.countOnlyStatus,
          }),
      handler: (_req, _res, next) => {
        next(
          new AppError(
            429,
            "RATE_LIMITED",
            "Too many requests. Please try again later.",
          ),
        );
      },
      // X-Forwarded-For is deliberately ignored unless TRUST_PROXY says
      // otherwise; its presence is not a misconfiguration worth warning about.
      validate: { xForwardedForHeader: false },
    });

  return {
    global: build({
      name: "global",
      windowMs: MINUTE,
      limit: settings.globalPerMinute,
      key: "ip",
      failureMode: "fallback-to-memory",
    }),
    publicRoutes: build({
      name: "public",
      windowMs: MINUTE,
      limit: settings.publicPerMinute,
      key: "ip",
      failureMode: "fallback-to-memory",
    }),
    adminRoutes: build({
      name: "admin",
      windowMs: MINUTE,
      limit: settings.adminPerMinute,
      key: "ip",
      failureMode: "fail-closed",
    }),
    publicAuthFailures: build({
      name: "public-auth-failures",
      windowMs: 15 * MINUTE,
      limit: settings.publicAuthFailuresPer15Minutes,
      key: "ip",
      failureMode: "fallback-to-memory",
      countOnlyStatus: 401,
    }),
    adminAuthFailures: build({
      name: "admin-auth-failures",
      windowMs: 15 * MINUTE,
      limit: settings.adminAuthFailuresPer15Minutes,
      key: "ip",
      failureMode: "fail-closed",
      countOnlyStatus: 401,
    }),
    publicIdentity: build({
      name: "public-identity",
      windowMs: MINUTE,
      limit: settings.publicIdentityPerMinute,
      key: "identity",
      failureMode: "fallback-to-memory",
    }),
    adminIdentity: build({
      name: "admin-identity",
      windowMs: MINUTE,
      limit: settings.adminIdentityPerMinute,
      key: "identity",
      failureMode: "fail-closed",
    }),
  };
}
