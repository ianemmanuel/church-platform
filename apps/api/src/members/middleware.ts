import type { DatabaseClient } from "@repo/db";
import type { RequestHandler } from "express";
import { getIdentity } from "../auth/middleware.js";
import { requireActive, resolveMember, type Member } from "./principal.js";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace -- Express' documented augmentation point
  namespace Express {
    interface Request {
      /** Set only by `loadMember`, after public authentication. */
      member?: Member;
    }
  }
}

/** Mounted after `requireAuthentication(publicVerifier)`. */
export function loadMember(db: DatabaseClient): RequestHandler {
  return async (req, _res, next) => {
    try {
      req.member = requireActive(
        await resolveMember(db, getIdentity(req, "public")),
      );
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function getMember(req: { member?: Member }): Member {
  if (req.member === undefined) {
    throw new Error("Route expected a member; mount loadMember first");
  }
  return req.member;
}
