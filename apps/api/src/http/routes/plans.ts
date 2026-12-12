/** Reading-plan routes: public, member and staff. Services decide. */
import { Router } from "express";
import { z } from "zod";
import {
  getPrincipal,
  requirePermission,
} from "../../authorization/middleware.js";
import { getMember } from "../../members/middleware.js";
import type { PlanManagement } from "../../plans/management.js";
import type { PlanReader } from "../../plans/reader.js";
import { NotFoundError } from "../errors.js";
import { parse, respond, slugParam, uuidParam } from "../handlers.js";

const pageQuery = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(30).default(12),
});
// Field VALUES are validated by the service; these reject unknown keys.
const fields = {
  title: z.unknown().optional(),
  description: z.unknown().optional(),
  days: z.unknown().optional(),
};
const createBody = z.strictObject(fields);
const version = z.number().int().min(1);
const updateBody = z.strictObject({ expectedVersion: version, ...fields });
const actionBody = z.strictObject({ expectedVersion: version });

export function createPublicPlanRouter(reader: PlanReader): Router {
  const router = Router();
  const cache = "public, max-age=30, stale-while-revalidate=60";
  router.get(
    "/plans",
    respond((req) => reader.publicList(parse(pageQuery, req.query)), cache),
  );
  router.get(
    "/plans/:slug",
    respond((req) => reader.publicGet(slugParam(req)), cache),
  );
  return router;
}

function dayParam(value: unknown): number {
  const day = z.coerce.number().int().min(1).max(366).safeParse(value);
  if (!day.success) throw new NotFoundError();
  return day.data;
}

export function registerMemberPlanRoutes(
  router: Router,
  reader: PlanReader,
): void {
  router.get(
    "/plans",
    respond((req) => reader.memberList(getMember(req))),
  );
  router.get(
    "/plans/:slug",
    respond((req) => reader.memberGet(getMember(req), slugParam(req))),
  );
  router.put(
    "/plans/:slug/enrollment",
    respond((req) => reader.enroll(getMember(req), slugParam(req))),
  );
  router.delete(
    "/plans/:slug/enrollment",
    respond((req) => reader.leave(getMember(req), slugParam(req))),
  );
  router.post(
    "/plans/:slug/enrollment/restart",
    respond((req) => reader.restart(getMember(req), slugParam(req))),
  );
  router.put(
    "/plans/:slug/days/:day/completion",
    respond((req) =>
      reader.completeDay(
        getMember(req),
        slugParam(req),
        dayParam(req.params["day"]),
      ),
    ),
  );
  router.delete(
    "/plans/:slug/days/:day/completion",
    respond((req) =>
      reader.undoDay(
        getMember(req),
        slugParam(req),
        dayParam(req.params["day"]),
      ),
    ),
  );
}

export function createAdminPlanRouter(plans: PlanManagement): Router {
  const router = Router();
  router.use(requirePermission("plans.manage"));
  router.get(
    "/",
    respond((req) =>
      plans.list(getPrincipal(req), parse(pageQuery, req.query)),
    ),
  );
  router.post(
    "/",
    respond(async (req, res) => {
      const created = await plans.create(
        getPrincipal(req),
        parse(createBody, req.body),
      );
      res.status(201);
      return created;
    }),
  );
  router.get(
    "/sermon-options",
    respond((req) => plans.sermonOptions(getPrincipal(req))),
  );
  router.get(
    "/:id",
    respond((req) => plans.get(getPrincipal(req), uuidParam(req, "id"))),
  );
  router.patch(
    "/:id",
    respond((req) => {
      const { expectedVersion, ...rest } = parse(updateBody, req.body);
      return plans.update(getPrincipal(req), uuidParam(req, "id"), {
        expectedVersion,
        fields: rest,
      });
    }),
  );
  router.post(
    "/:id/actions/:action",
    respond((req) =>
      plans.transition(
        getPrincipal(req),
        uuidParam(req, "id"),
        String(req.params["action"]),
        parse(actionBody, req.body).expectedVersion,
      ),
    ),
  );
  return router;
}
