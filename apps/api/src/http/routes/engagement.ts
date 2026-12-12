/** Anonymous recording and the staff dashboard. */
import { Router, type RequestHandler } from "express";
import { z } from "zod";
import {
  getPrincipal,
  requirePermission,
} from "../../authorization/middleware.js";
import type { EngagementService } from "../../engagement/engagement.js";
import { parse, respond, slugParam } from "../handlers.js";

// No counts, timestamps or identities are accepted from the client.
const recordBody = z.strictObject({
  kind: z.enum(["VIEW", "READ"]),
  visitorId: z.uuid(),
});
const reportQuery = z.object({
  days: z.enum(["7", "30", "90"]).default("30"),
});

export function createPublicEngagementRouter(
  engagement: EngagementService,
  limit: RequestHandler,
): Router {
  const router = Router();
  router.post(
    "/messages/:slug/engagement",
    limit,
    respond((req) =>
      engagement.record(slugParam(req), parse(recordBody, req.body)),
    ),
  );
  return router;
}

export function createAnalyticsRouter(engagement: EngagementService): Router {
  const router = Router();
  router.use(requirePermission("analytics.view"));
  router.get(
    "/",
    respond((req) => {
      const days = Number(parse(reportQuery, req.query).days) as 7 | 30 | 90;
      return engagement.report(getPrincipal(req), days);
    }),
  );
  return router;
}
