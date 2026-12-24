import { webhookAudit } from "./audit/audit.js";
import { createDatabaseClient, pingDatabase } from "@repo/db";
import { createApp } from "./app.js";
import { createContentService } from "./content/messages.js";
import { createMediaService } from "./media/media-service.js";
import { createSupabaseObjectStorage } from "./storage/supabase-storage.js";
import { createClerkSessionVerifier } from "./auth/clerk-verifier.js";
import { loadEnv } from "./config/env.js";
import { createLogger } from "./infrastructure/logger.js";
import {
  createPrivilegedClerkApi,
  privilegedClerkConfig,
} from "./clerk/privileged-clerk-api.js";
import { createClerkIdentitySync } from "./identity-sync/clerk-identity-sync.js";
import { createInvitationService } from "./invitations/invitations.js";
import { createAdministrationService } from "./authorization/administration.js";

function requireValue(value: string | undefined): string {
  if (value === undefined) {
    throw new Error("Required configuration value is missing");
  }
  return value;
}

/**
 * Process entry point: wires infrastructure, starts the HTTP server and
 * owns graceful shutdown.
 */
async function main(): Promise<void> {
  const env = loadEnv();
  const logger = createLogger(env);

  const db = createDatabaseClient({
    connectionString: env.DATABASE_URL,
    ...(env.DATABASE_POOL_MAX === undefined
      ? {}
      : { maxConnections: env.DATABASE_POOL_MAX }),
  });

  // Report database reachability at startup, but keep serving: liveness stays
  // healthy and /health/ready reports 503 until the database is available.
  try {
    const latencyMs = await pingDatabase(db);
    logger.info({ latencyMs }, "Database connection verified");
  } catch (error) {
    logger.warn(
      { err: error },
      "Database is not reachable at startup; /health/ready will report 503",
    );
  }

  const onKeyRefresh = (
    result: Parameters<
      NonNullable<
        Parameters<typeof createClerkSessionVerifier>[0]["onKeyRefresh"]
      >
    >[0],
  ) => {
    if (result.ok) {
      logger.info(
        { domain: result.domain, keyCount: result.keyCount },
        "Fetched Clerk signing keys",
      );
    } else {
      logger.error(
        { domain: result.domain, reason: result.reason },
        "Could not fetch Clerk signing keys",
      );
    }
  };

  // One verifier per Clerk instance; each trusts only its own instance.
  // loadEnv() has already guaranteed both are fully configured.
  const publicVerifier = createClerkSessionVerifier({
    domain: "public",
    issuer: requireValue(env.CLERK_PUBLIC_ISSUER),
    secretKey: env.CLERK_PUBLIC_SECRET_KEY,
    jwtKey: env.CLERK_PUBLIC_JWT_KEY,
    authorizedParties: env.CLERK_PUBLIC_AUTHORIZED_PARTIES,
    onKeyRefresh,
  });
  const privilegedVerifier = createClerkSessionVerifier({
    domain: "privileged",
    issuer: requireValue(env.CLERK_ADMIN_ISSUER),
    secretKey: env.CLERK_ADMIN_SECRET_KEY,
    jwtKey: env.CLERK_ADMIN_JWT_KEY,
    authorizedParties: env.CLERK_ADMIN_AUTHORIZED_PARTIES,
    onKeyRefresh,
  });

  // Webhook endpoints stay rejected (503) until their secrets are set.
  for (const [name, secret] of [
    [
      "CLERK_PUBLIC_WEBHOOK_SIGNING_SECRET",
      env.CLERK_PUBLIC_WEBHOOK_SIGNING_SECRET,
    ],
    [
      "CLERK_ADMIN_WEBHOOK_SIGNING_SECRET",
      env.CLERK_ADMIN_WEBHOOK_SIGNING_SECRET,
    ],
  ] as const) {
    if (secret === undefined) {
      logger.warn(
        { variable: name },
        "Webhook signing secret not set; that webhook endpoint rejects all deliveries",
      );
    }
  }

  const invitations =
    env.CLERK_ADMIN_SECRET_KEY === undefined
      ? undefined
      : createInvitationService({
          db,
          clerk: createPrivilegedClerkApi(
            privilegedClerkConfig(env.CLERK_ADMIN_SECRET_KEY),
          ),
          adminAppOrigin: env.ADMIN_APP_ORIGIN,
          adminIssuer: requireValue(env.CLERK_ADMIN_ISSUER),
          logger,
        });

  const storage =
    env.SUPABASE_URL === undefined ||
    env.SUPABASE_SERVICE_ROLE_KEY === undefined
      ? undefined
      : createSupabaseObjectStorage({
          url: env.SUPABASE_URL,
          serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY,
          bucket: env.SUPABASE_STORAGE_BUCKET,
        });
  if (storage === undefined) {
    logger.warn("Supabase Storage is not configured; cover uploads answer 503");
  }
  const media = createMediaService({
    db,
    storage,
    logger,
    readTtlSeconds: env.MEDIA_SIGNED_READ_TTL_SECONDS,
  });

  const app = createApp({
    logger,
    db,
    media,
    content: createContentService({ db, media }),
    publicVerifier,
    privilegedVerifier,
    corsAllowedOrigins: env.CORS_ALLOWED_ORIGINS,
    trustProxy: env.TRUST_PROXY,
    identitySync: createClerkIdentitySync(db),
    // Every administration route checks permissions (database, per request).
    administration: createAdministrationService({ db, invitations }),
    // The webhook path confirms invitation acceptances.
    ...(invitations === undefined
      ? {}
      : {
          confirmInvitation: (id: string) =>
            invitations.confirmAcceptance(id, webhookAudit),
        }),
    webhooks: {
      public: {
        issuer: requireValue(env.CLERK_PUBLIC_ISSUER),
        signingSecret: env.CLERK_PUBLIC_WEBHOOK_SIGNING_SECRET,
      },
      privileged: {
        issuer: requireValue(env.CLERK_ADMIN_ISSUER),
        signingSecret: env.CLERK_ADMIN_WEBHOOK_SIGNING_SECRET,
      },
    },
    rateLimits: {
      globalPerMinute: env.RATE_LIMIT_GLOBAL_PER_MINUTE,
      publicPerMinute: env.RATE_LIMIT_PUBLIC_PER_MINUTE,
      adminPerMinute: env.RATE_LIMIT_ADMIN_PER_MINUTE,
      publicAuthFailuresPer15Minutes:
        env.RATE_LIMIT_PUBLIC_AUTH_FAILURES_PER_15_MINUTES,
      adminAuthFailuresPer15Minutes:
        env.RATE_LIMIT_ADMIN_AUTH_FAILURES_PER_15_MINUTES,
      publicIdentityPerMinute: env.RATE_LIMIT_PUBLIC_IDENTITY_PER_MINUTE,
      adminIdentityPerMinute: env.RATE_LIMIT_ADMIN_IDENTITY_PER_MINUTE,
      webhookPerMinute: env.RATE_LIMIT_WEBHOOK_PER_MINUTE,
      contentPerMinute: env.RATE_LIMIT_CONTENT_PER_MINUTE,
      memberWritePerMinute: env.RATE_LIMIT_MEMBER_WRITE_PER_MINUTE,
      commentWritePerMinute: env.RATE_LIMIT_COMMENT_WRITE_PER_MINUTE,
      engagementPerMinute: env.RATE_LIMIT_ENGAGEMENT_PER_MINUTE,
      directoryReadPerMinute: env.RATE_LIMIT_DIRECTORY_READ_PER_MINUTE,
    },
  });
  const server = app.listen(env.PORT, env.HOST, () => {
    logger.info(
      { host: env.HOST, port: env.PORT, nodeEnv: env.NODE_ENV },
      "API listening",
    );
  });

  server.on("error", (error) => {
    logger.fatal({ err: error }, "HTTP server failed");
    process.exit(1);
  });

  let shuttingDown = false;

  const shutdown = async (reason: string, exitCode: number): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ reason }, "Shutting down");

    const forceExit = setTimeout(() => {
      logger.error(
        { timeoutMs: env.SHUTDOWN_TIMEOUT_MS },
        "Graceful shutdown timed out; closing remaining connections",
      );
      server.closeAllConnections();
      process.exit(1);
    }, env.SHUTDOWN_TIMEOUT_MS);
    forceExit.unref();

    // Stop accepting new connections and let in-flight requests finish.
    await new Promise<void>((resolve) => {
      server.close(() => {
        resolve();
      });
      server.closeIdleConnections();
    });

    try {
      await db.$disconnect();
    } catch (error) {
      logger.error({ err: error }, "Error while disconnecting from database");
      exitCode = 1;
    }

    logger.info("Shutdown complete");
    logger.flush();
    process.exit(exitCode);
  };

  process.once("SIGINT", () => void shutdown("SIGINT", 0));
  process.once("SIGTERM", () => void shutdown("SIGTERM", 0));
  process.on("unhandledRejection", (reason) => {
    logger.fatal({ err: reason }, "Unhandled promise rejection");
    void shutdown("unhandledRejection", 1);
  });
  process.on("uncaughtException", (error) => {
    logger.fatal({ err: error }, "Uncaught exception");
    void shutdown("uncaughtException", 1);
  });
}

main().catch((error: unknown) => {
  // The logger may not exist yet (e.g. invalid environment), so use stderr.
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
