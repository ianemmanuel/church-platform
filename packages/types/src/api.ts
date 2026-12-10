/**
 * Wire-level contracts of the central API that are shared between the API
 * (which produces them) and the web/admin applications (which consume them).
 *
 * Only response shapes that every client must understand live here. Domain
 * types are added when their modules are designed.
 */

/** Body returned by the API for every error response. */
export interface ApiErrorResponse {
  error: {
    /** Stable, machine-readable error code (e.g. `NOT_FOUND`). */
    code: string;
    /** Human-readable message that is safe to show to end users. */
    message: string;
    /** Correlates the response with server logs. */
    requestId: string;
    /** Optional structured details, e.g. validation issues. */
    details?: unknown;
  };
}

export type HealthStatus = "ok" | "error";

/** Body of `GET /health` (liveness: the process is up). */
export interface LivenessResponse {
  status: HealthStatus;
  uptimeSeconds: number;
  timestamp: string;
}

/** Body of `GET /health/ready` (readiness: dependencies are reachable). */
export interface ReadinessResponse {
  status: HealthStatus;
  checks: {
    database: {
      status: HealthStatus;
      latencyMs?: number;
    };
  };
  timestamp: string;
}
