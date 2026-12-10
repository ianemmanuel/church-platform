import { createDatabaseClient, pingDatabase } from "@repo/db";
import { createApp } from "./app.js";
import { loadEnv } from "./config/env.js";
import { createLogger } from "./infrastructure/logger.js";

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

  const app = createApp({ logger, db });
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
