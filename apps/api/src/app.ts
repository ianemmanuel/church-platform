import { randomUUID } from "node:crypto";
import type { DatabaseClient } from "@repo/db";
import express, { type Express } from "express";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import type { Logger } from "./infrastructure/logger.js";
import {
  errorHandler,
  notFoundHandler,
} from "./http/middleware/error-handler.js";
import { createHealthRouter } from "./http/routes/health.js";

export interface AppDependencies {
  logger: Logger;
  db: DatabaseClient;
}

/**
 * Builds the Express application. Pure construction: no listening, no
 * process handlers, no environment access. That keeps it usable from tests
 * and keeps startup and shutdown concerns in server.ts.
 */
export function createApp({ logger, db }: AppDependencies): Express {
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
  app.use(helmet());
  app.use(express.json({ limit: "100kb" }));

  app.use("/health", createHealthRouter({ db }));

  // Feature modules are mounted here in later phases.

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
