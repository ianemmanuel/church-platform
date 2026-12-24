/**
 * Member routes, mounted under `/v1/public` AFTER public authentication.
 * `loadMember` turns the verified identity into an active internal member;
 * no handler ever takes a user id from the request.
 */
import type { DatabaseClient } from "@repo/db";
import type { MemberMeResponse } from "@repo/types";
import { Router, type RequestHandler } from "express";
import { z } from "zod";
import type { BookmarkService } from "../../bookmarks/bookmarks.js";
import type { DirectoryService } from "../../directory/directory.js";
import type { CommentService } from "../../community/comments.js";
import { getMember, loadMember } from "../../members/middleware.js";
import { createProfileService } from "../../members/profile.js";
import type { NoteService } from "../../notes/notes.js";
import type { PlanReader } from "../../plans/reader.js";
import { parse, respond } from "../handlers.js";
import { registerMemberBookmarkRoutes } from "./bookmarks.js";
import { registerMemberDirectoryRoutes } from "./directory.js";
import { registerMemberCommentRoutes } from "./community.js";
import { registerMemberNoteRoutes } from "./notes.js";
import { registerMemberPlanRoutes } from "./plans.js";

export interface MemberRouterDeps {
  db: DatabaseClient;
  plans: PlanReader;
  notes: NoteService;
  bookmarks: BookmarkService;
  comments: CommentService;
  directory: DirectoryService;
  directoryReadLimit: RequestHandler;
  /** Stricter limit for posting, editing and reporting comments. */
  commentLimit: RequestHandler;
  /** Identity-keyed limit applied to every request that changes something. */
  writeLimit: RequestHandler;
}

const profileBody = z.strictObject({ displayName: z.string().nullable() });

export function createMemberRouter({
  db,
  plans,
  notes,
  bookmarks,
  comments,
  directory,
  directoryReadLimit,
  commentLimit,
  writeLimit,
}: MemberRouterDeps): Router {
  const router = Router();
  const profile = createProfileService(db);
  router.use((_req, res, next) => {
    // Everything here is private to one person.
    res.set("Cache-Control", "no-store");
    next();
  });
  router.use((req, res, next) => {
    if (req.method === "GET" || req.method === "HEAD") next();
    else void writeLimit(req, res, next);
  });
  router.use(loadMember(db));

  router.get(
    "/me",
    respond(async (req): Promise<MemberMeResponse> =>
      profile.get(getMember(req)),
    ),
  );

  registerMemberPlanRoutes(router, plans);
  registerMemberNoteRoutes(router, notes);
  registerMemberBookmarkRoutes(router, bookmarks);
  registerMemberDirectoryRoutes(router, directory, directoryReadLimit);
  registerMemberCommentRoutes(router, comments, commentLimit);
  router.patch(
    "/me",
    respond((req) =>
      profile.setDisplayName(
        getMember(req),
        parse(profileBody, req.body).displayName,
      ),
    ),
  );

  return router;
}
