/**
 * The member directory. Mounted by the member router, so every route has an
 * active member, is `no-store`, and takes no user id from the client.
 */
import type { RequestHandler, Router } from "express";
import { z } from "zod";
import type { DirectoryService } from "../../directory/directory.js";
import { getMember } from "../../members/middleware.js";
import { parse, respond, uuidParam } from "../handlers.js";

const listQuery = z.strictObject({
  q: z.string().max(50).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(30).default(20),
});

export function registerMemberDirectoryRoutes(
  router: Router,
  directory: DirectoryService,
  /** Slows bulk copying of other members' names. */
  readLimit: RequestHandler,
): void {
  // Before "/:id", which would otherwise claim "me".
  router.get(
    "/directory/me",
    respond((req) => directory.status(getMember(req))),
  );
  router.put(
    "/directory/me",
    respond((req) => directory.join(getMember(req))),
  );
  router.delete(
    "/directory/me",
    respond((req) => directory.leave(getMember(req))),
  );
  router.get(
    "/directory",
    readLimit,
    respond((req) => directory.list(parse(listQuery, req.query))),
  );
  router.get(
    "/directory/:id",
    readLimit,
    respond((req) => directory.get(uuidParam(req, "id"))),
  );
}
