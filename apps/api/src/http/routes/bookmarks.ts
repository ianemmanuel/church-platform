/** A member's saved sermons. Mounted by the member router (`no-store`). */
import type { Request, Router } from "express";
import { z } from "zod";
import type { BookmarkService } from "../../bookmarks/bookmarks.js";
import { getMember } from "../../members/middleware.js";
import { parse, respond } from "../handlers.js";

const slugParams = z.object({
  slug: z
    .string()
    .max(100)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
});
const listQuery = z.strictObject({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(30).default(12),
});

export function registerMemberBookmarkRoutes(
  router: Router,
  bookmarks: BookmarkService,
): void {
  const slugOf = (req: Request) => parse(slugParams, req.params).slug;
  router.get(
    "/bookmarks",
    respond((req) =>
      bookmarks.list(getMember(req), parse(listQuery, req.query)),
    ),
  );
  router.get(
    "/bookmarks/:slug",
    respond((req) => bookmarks.status(getMember(req), slugOf(req))),
  );
  router.put(
    "/bookmarks/:slug",
    respond((req) => bookmarks.save(getMember(req), slugOf(req))),
  );
  router.delete(
    "/bookmarks/:slug",
    respond((req) => bookmarks.remove(getMember(req), slugOf(req))),
  );
}
