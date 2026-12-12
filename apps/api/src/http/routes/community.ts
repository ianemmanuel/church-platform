/** Comments and announcements: public, member and staff routes. */
import { Router, type RequestHandler } from "express";
import { z } from "zod";
import {
  getPrincipal,
  requirePermission,
} from "../../authorization/middleware.js";
import type { AnnouncementService } from "../../community/announcements.js";
import type { CommentService } from "../../community/comments.js";
import type { ModerationService } from "../../community/moderation.js";
import { getMember } from "../../members/middleware.js";
import { parse, respond, slugParam, uuidParam } from "../handlers.js";

const pageQuery = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(30).default(10),
});
const queueQuery = pageQuery.extend({
  view: z.enum(["reported", "all", "hidden"]).default("reported"),
});
const commentBody = z.strictObject({
  body: z.unknown(),
  replyTo: z.uuid().optional(),
});
const editBody = z.strictObject({ body: z.unknown() });
const reasonBody = z.strictObject({ reason: z.unknown().optional() });
const restrictBody = z.strictObject({
  userId: z.uuid(),
  reason: z.unknown().optional(),
});

const timestamp = z.iso.datetime({ offset: true }).nullable().optional();
const announcementFields = {
  title: z.unknown().optional(),
  body: z.unknown().optional(),
  publishAt: timestamp,
  expiresAt: timestamp,
};
const createAnnouncement = z.strictObject(announcementFields);
const version = z.number().int().min(1);
const updateAnnouncement = z.strictObject({
  expectedVersion: version,
  ...announcementFields,
});
const actionBody = z.strictObject({ expectedVersion: version });

export function createPublicCommunityRouter(
  comments: CommentService,
  announcements: AnnouncementService,
): Router {
  const router = Router();
  const cache = "public, max-age=30";
  // Not cached: moderation must take effect at once.
  router.get(
    "/messages/:slug/comments",
    respond((req) =>
      comments.publicList(slugParam(req), parse(pageQuery, req.query)),
    ),
  );
  router.get(
    "/announcements",
    respond(
      (req) => announcements.publicList(parse(pageQuery, req.query)),
      cache,
    ),
  );
  router.get(
    "/announcements/:slug",
    respond((req) => announcements.publicGet(slugParam(req)), cache),
  );
  return router;
}

export function registerMemberCommentRoutes(
  router: Router,
  comments: CommentService,
  commentLimit: RequestHandler,
): void {
  router.get(
    "/sermons/:slug/comments/mine",
    respond((req) => comments.mine(getMember(req), slugParam(req))),
  );
  router.post(
    "/sermons/:slug/comments",
    commentLimit,
    respond(async (req, res) => {
      const created = await comments.create(
        getMember(req),
        slugParam(req),
        parse(commentBody, req.body),
      );
      res.status(201);
      return created;
    }),
  );
  router.patch(
    "/comments/:id",
    commentLimit,
    respond((req) =>
      comments.edit(
        getMember(req),
        uuidParam(req, "id"),
        parse(editBody, req.body),
      ),
    ),
  );
  router.delete(
    "/comments/:id",
    respond((req) => comments.remove(getMember(req), uuidParam(req, "id"))),
  );
  router.post(
    "/comments/:id/reports",
    commentLimit,
    respond((req) =>
      comments.report(
        getMember(req),
        uuidParam(req, "id"),
        parse(reasonBody, req.body),
      ),
    ),
  );
}

export function createModerationRouter(moderation: ModerationService): Router {
  const router = Router();
  router.use(requirePermission("comments.moderate"));
  router.get(
    "/",
    respond((req) =>
      moderation.queue(getPrincipal(req), parse(queueQuery, req.query)),
    ),
  );
  router.get(
    "/restrictions",
    respond((req) => moderation.restrictions(getPrincipal(req))),
  );
  router.post(
    "/restrictions",
    respond((req) => {
      const { userId, reason } = parse(restrictBody, req.body);
      return moderation.restrict(getPrincipal(req), userId, { reason });
    }),
  );
  router.delete(
    "/restrictions/:userId",
    respond((req) =>
      moderation.lift(getPrincipal(req), uuidParam(req, "userId")),
    ),
  );
  router.post(
    "/:id/actions/:action",
    respond((req) =>
      moderation.act(
        getPrincipal(req),
        uuidParam(req, "id"),
        String(req.params["action"]),
      ),
    ),
  );
  return router;
}

export function createAdminAnnouncementRouter(
  announcements: AnnouncementService,
): Router {
  const router = Router();
  router.use(requirePermission("announcements.manage"));
  router.get(
    "/",
    respond((req) =>
      announcements.list(getPrincipal(req), parse(pageQuery, req.query)),
    ),
  );
  router.post(
    "/",
    respond(async (req, res) => {
      const created = await announcements.create(
        getPrincipal(req),
        parse(createAnnouncement, req.body),
      );
      res.status(201);
      return created;
    }),
  );
  router.get(
    "/:id",
    respond((req) =>
      announcements.get(getPrincipal(req), uuidParam(req, "id")),
    ),
  );
  router.patch(
    "/:id",
    respond((req) => {
      const { expectedVersion, ...rest } = parse(updateAnnouncement, req.body);
      return announcements.update(
        getPrincipal(req),
        uuidParam(req, "id"),
        expectedVersion,
        rest,
      );
    }),
  );
  router.post(
    "/:id/actions/:action",
    respond((req) =>
      announcements.transition(
        getPrincipal(req),
        uuidParam(req, "id"),
        String(req.params["action"]),
        parse(actionBody, req.body).expectedVersion,
      ),
    ),
  );
  return router;
}
