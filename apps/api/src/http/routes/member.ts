/**
 * Member routes, mounted under `/v1/public` AFTER public authentication.
 * `loadMember` turns the verified identity into an active internal member;
 * no handler ever takes a user id from the request.
 */
import type { DatabaseClient } from "@repo/db";
import type { MemberMeResponse } from "@repo/types";
import { Router } from "express";
import { getMember, loadMember } from "../../members/middleware.js";
import { createProfileService } from "../../members/profile.js";
import { respond } from "../handlers.js";

export interface MemberRouterDeps {
  db: DatabaseClient;
}

export function createMemberRouter({ db }: MemberRouterDeps): Router {
  const router = Router();
  const profile = createProfileService(db);
  router.use((_req, res, next) => {
    // Everything here is private to one person.
    res.set("Cache-Control", "no-store");
    next();
  });
  router.use(loadMember(db));

  router.get(
    "/me",
    respond(async (req): Promise<MemberMeResponse> =>
      profile.get(getMember(req)),
    ),
  );

  return router;
}
