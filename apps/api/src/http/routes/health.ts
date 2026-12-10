import { pingDatabase, type DatabaseClient } from "@repo/db";
import type { LivenessResponse, ReadinessResponse } from "@repo/types";
import { Router } from "express";

export interface HealthRouterDependencies {
  db: DatabaseClient;
}

/**
 * Operational endpoints.
 *
 * - `GET /health`: liveness. The process is up and serving HTTP. Never
 *   touches dependencies, so a database outage does not cause restarts.
 * - `GET /health/ready`: readiness. Verifies database connectivity and
 *   returns 503 when the API cannot serve real traffic.
 */
export function createHealthRouter({ db }: HealthRouterDependencies): Router {
  const router = Router();

  router.get("/", (_req, res) => {
    const body: LivenessResponse = {
      status: "ok",
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    };
    res.set("Cache-Control", "no-store").json(body);
  });

  router.get("/ready", async (req, res) => {
    let body: ReadinessResponse;

    try {
      const latencyMs = await pingDatabase(db);
      body = {
        status: "ok",
        checks: { database: { status: "ok", latencyMs } },
        timestamp: new Date().toISOString(),
      };
    } catch (error) {
      req.log.error({ err: error }, "Readiness check: database unreachable");
      body = {
        status: "error",
        checks: { database: { status: "error" } },
        timestamp: new Date().toISOString(),
      };
    }

    res
      .status(body.status === "ok" ? 200 : 503)
      .set("Cache-Control", "no-store")
      .json(body);
  });

  return router;
}
