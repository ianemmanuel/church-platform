import { requestContext } from "./infrastructure/request-context.js";
import { randomUUID } from "node:crypto";
import type { DatabaseClient } from "@repo/db";
import cors from "cors";
import express, { Router, type Express } from "express";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import type { ClerkSessionVerifier } from "./auth/clerk-verifier.js";
import type { Logger } from "./infrastructure/logger.js";
import {
  errorHandler,
  notFoundHandler,
} from "./http/middleware/error-handler.js";
import { rejectControlCharacters } from "./http/middleware/reject-control-characters.js";
import { createHealthRouter } from "./http/routes/health.js";
import {
  createRateLimiters,
  type RateLimitSettings,
} from "./http/rate-limit/limiters.js";
import { createClerkWebhookRouter } from "./http/routes/clerk-webhooks.js";
import { createIdentityRouter } from "./http/routes/identity.js";
import type { ClerkIdentitySync } from "./identity-sync/clerk-identity-sync.js";
import {
  createAdministrationService,
  type AdministrationService,
} from "./authorization/administration.js";
import { createAdministrationRouter } from "./http/routes/administration.js";
import {
  errorForLog,
  requestForLog,
} from "./infrastructure/log-serializers.js";
import { createMemberRouter } from "./http/routes/member.js";
import { createAnnouncementService } from "./community/announcements.js";
import { createCommentService } from "./community/comments.js";
import { createModerationService } from "./community/moderation.js";
import { createEngagementService } from "./engagement/engagement.js";
import { createPublicCommunityRouter } from "./http/routes/community.js";
import { createPublicEngagementRouter } from "./http/routes/engagement.js";
import { createPublicContentRouter } from "./http/routes/content.js";
import {
  createContentService,
  type ContentService,
} from "./content/messages.js";
import { createPublicPlanRouter } from "./http/routes/plans.js";
import { createNoteService } from "./notes/notes.js";
import { createBookmarkService } from "./bookmarks/bookmarks.js";
import { createDirectoryService } from "./directory/directory.js";
import { createPlanManagement } from "./plans/management.js";
import { createPlanReader } from "./plans/reader.js";
import {
  createMediaService,
  type MediaService,
} from "./media/media-service.js";

export interface AppDependencies {
  logger: Logger;
  db: DatabaseClient;
  /** Verifier bound to the public Clerk instance (apps/web). */
  publicVerifier: ClerkSessionVerifier;
  /** Verifier bound to the privileged Clerk instance (apps/admin). */
  privilegedVerifier: ClerkSessionVerifier;
  /** Exact browser origins allowed to call the API. Empty: no CORS headers. */
  corsAllowedOrigins: readonly string[];
  /**
   * Express "trust proxy" (from TRUST_PROXY). `false`: client IP is the TCP
   * peer and forwarded headers are ignored.
   */
  trustProxy: false | number | string[];
  /** express-rate-limit policies (in-memory counters, per process). */
  rateLimits: RateLimitSettings;
  /** Per-application Clerk webhook configuration. */
  webhooks: {
    public: ClerkWebhookEndpointConfig;
    privileged: ClerkWebhookEndpointConfig;
  };
  /** Applies verified Clerk user events to the identity projection. */
  identitySync: ClerkIdentitySync;
  /**
   * Confirms invitation acceptances claimed through the ADMIN webhook route
   * (asks the privileged Clerk application). Undefined: reconciliation only.
   */
  confirmInvitation?: (invitationId: string) => Promise<unknown>;
  /**
   * Authorized administration operations behind /v1/admin. Default: built
   * from `db` without invitations (invitation routes answer 503).
   */
  administration?: AdministrationService;
  /** Sermons and cover uploads. Default: built from `db`, storage unset. */
  content?: ContentService;
  media?: MediaService;
}

export interface ClerkWebhookEndpointConfig {
  /** Issuer of that Clerk application (same as its token verifier's). */
  issuer: string;
  /** Unset: the endpoint rejects all deliveries (503) until configured. */
  signingSecret: string | undefined;
}

/** Clerk user payloads are a few KB; this leaves ample headroom. */
const WEBHOOK_BODY_LIMIT = "256kb";

/**
 * Sermon bodies (100,000 characters) and reading plans (up to 366 days) can
 * encode to far more than 100 KB. The first parser to run wins.
 */
function adminBodyParser(): Router {
  const router = Router();
  router.use(["/content", "/announcements"], express.json({ limit: "700kb" }));
  router.use("/plans", express.json({ limit: "2mb" }));
  router.use(express.json({ limit: "100kb" }));
  return router;
}

/**
 * Builds the Express application. Pure construction: no listening, no
 * process handlers, no environment access. That keeps it usable from tests
 * and keeps startup and shutdown concerns in server.ts.
 */
export function createApp({
  logger,
  db,
  publicVerifier,
  privilegedVerifier,
  corsAllowedOrigins,
  trustProxy,
  rateLimits,
  webhooks,
  identitySync,
  confirmInvitation,
  administration = createAdministrationService({ db, invitations: undefined }),
  media = createMediaService({
    db,
    storage: undefined,
    logger,
    readTtlSeconds: 6 * 60 * 60,
  }),
  content = createContentService({ db, media }),
}: AppDependencies): Express {
  const app = express();

  app.disable("x-powered-by");
  app.set("trust proxy", trustProxy);
  const limiters = createRateLimiters(rateLimits);
  const planReader = createPlanReader(db);
  const comments = createCommentService(db);
  const engagement = createEngagementService(db, { media });
  const announcements = createAnnouncementService(db);

  app.use(
    pinoHttp({
      logger,
      // Path only, allowlisted headers, scrubbed errors.
      serializers: { req: requestForLog, err: errorForLog },
      // Request IDs are always generated server-side; client-supplied values
      // are not trusted for log correlation.
      genReqId: (_req, res) => {
        const id = randomUUID();
        res.setHeader("X-Request-Id", id);
        return id;
      },
      customLogLevel: (_req, res, error) => {
        if (error !== undefined || res.statusCode >= 500) return "error";
        if (res.statusCode >= 400) return "warn";
        return "info";
      },
    }),
  );

  // Lets audit records carry the request's correlation id.
  app.use((req, _res, next) => {
    // genReqId above always makes a string.
    requestContext.run({ requestId: req.id as string }, next);
  });

  // CORS only lets listed browser origins read responses. It is NOT access
  // control: every protected route still verifies a bearer token. Tokens
  // travel in the Authorization header, so credentialed (cookie) CORS is off.
  if (corsAllowedOrigins.length > 0) {
    const allowed = new Set(corsAllowedOrigins);
    app.use(
      cors({
        origin: (origin, callback) => {
          callback(null, origin !== undefined && allowed.has(origin));
        },
        methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
        allowedHeaders: ["Authorization", "Content-Type"],
        exposedHeaders: ["X-Request-Id"],
        credentials: false,
        maxAge: 600,
      }),
    );
  }

  app.use(helmet());

  // Health probes come from orchestrators and are cheap; never rate limited.
  app.use("/health", createHealthRouter({ db }));

  // Clerk webhooks: one route per Clerk application; the route alone decides
  // which application (and signing secret) applies. Mounted BEFORE the global
  // limiter (own per-route limit, so browsing traffic cannot block Clerk's
  // deliveries or retries) and BEFORE express.json (the signature covers the
  // exact raw bytes). No session token: the Svix signature authenticates.
  const webhookRoute = (
    limiter: typeof limiters.publicWebhook,
    domain: "public" | "privileged",
  ) => [
    limiter,
    express.raw({ type: "application/json", limit: WEBHOOK_BODY_LIMIT }),
    createClerkWebhookRouter({
      domain,
      issuer: webhooks[domain].issuer,
      signingSecret: webhooks[domain].signingSecret,
      sync: identitySync,
      // Invitations exist only in the privileged application.
      ...(domain === "privileged" && confirmInvitation !== undefined
        ? { confirmInvitation }
        : {}),
    }),
  ];
  app.use(
    "/v1/webhooks/clerk/public",
    ...webhookRoute(limiters.publicWebhook, "public"),
  );
  app.use(
    "/v1/webhooks/clerk/admin",
    ...webhookRoute(limiters.adminWebhook, "privileged"),
  );

  // Baseline per-IP limit for everything else, before any body parsing.
  app.use(limiters.global);
  app.use(rejectControlCharacters);
  // Privileged bodies are parsed only AFTER authentication (below): some are
  // allowed to be large, and an anonymous caller must not make us parse them.
  app.use("/v1/admin", (_req, res, next) => {
    res.locals["parseBodyAfterAuthentication"] = true;
    next();
  });
  const smallJson = express.json({ limit: "100kb" });
  app.use((req, res, next) => {
    if (res.locals["parseBodyAfterAuthentication"] === true) next();
    else smallJson(req, res, next);
  });

  // Each identity domain is mounted with the verifier of exactly one Clerk
  // instance. The URL prefix (server-defined) selects the trusted instance.
  // Privileged routes get stricter limits.
  // Public reading: unauthenticated, live revisions only, no identity.
  app.use(
    "/v1/content",
    limiters.contentRoutes,
    createPublicContentRouter(content),
    createPublicPlanRouter(planReader),
    createPublicCommunityRouter(comments, announcements),
    createPublicEngagementRouter(engagement, limiters.engagement),
  );
  app.use(
    "/v1/public",
    limiters.publicRoutes,
    createIdentityRouter(
      publicVerifier,
      "public",
      {
        failedAuthentication: limiters.publicAuthFailures,
        afterAuthentication: [limiters.publicIdentity],
      },
      createMemberRouter({
        db,
        plans: planReader,
        notes: createNoteService(db),
        bookmarks: createBookmarkService(db, media),
        directory: createDirectoryService(db),
        directoryReadLimit: limiters.directoryRead,
        comments,
        commentLimit: limiters.commentWrite,
        writeLimit: limiters.memberWrite,
      }),
    ),
  );
  app.use(
    "/v1/admin",
    limiters.adminRoutes,
    createIdentityRouter(
      privilegedVerifier,
      "privileged",
      {
        failedAuthentication: limiters.adminAuthFailures,
        afterAuthentication: [limiters.adminIdentity, adminBodyParser()],
      },
      // Permission-checked administration (roles and permissions from the
      // database, per request).
      createAdministrationRouter({
        db,
        administration,
        content: { content, media },
        plans: createPlanManagement(db),
        community: {
          announcements,
          moderation: createModerationService(db),
        },
        engagement,
      }),
    ),
  );

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
