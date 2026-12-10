import { randomUUID } from "node:crypto";
import type { DatabaseClient } from "@repo/db";
import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import type { ClerkSessionVerifier } from "./auth/clerk-verifier.js";
import type { Logger } from "./infrastructure/logger.js";
import {
  errorHandler,
  notFoundHandler,
} from "./http/middleware/error-handler.js";
import { createHealthRouter } from "./http/routes/health.js";
import { createIdentityRouter } from "./http/routes/identity.js";

export interface AppDependencies {
  logger: Logger;
  db: DatabaseClient;
  /** Verifier bound to the public Clerk instance (apps/web). */
  publicVerifier: ClerkSessionVerifier;
  /** Verifier bound to the privileged Clerk instance (apps/admin). */
  privilegedVerifier: ClerkSessionVerifier;
  /** Exact browser origins allowed to call the API. Empty: no CORS headers. */
  corsAllowedOrigins: readonly string[];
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
}: AppDependencies): Express {
  const app = express();

  app.disable("x-powered-by");

  app.use(
    pinoHttp({
      logger,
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
  app.use(express.json({ limit: "100kb" }));

  app.use("/health", createHealthRouter({ db }));

  // Each identity domain is mounted with the verifier of exactly one Clerk
  // instance. The URL prefix (server-defined) selects the trusted instance.
  app.use("/v1/public", createIdentityRouter(publicVerifier, "public"));
  app.use("/v1/admin", createIdentityRouter(privilegedVerifier, "privileged"));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
