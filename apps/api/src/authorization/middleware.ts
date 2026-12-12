import type { DatabaseClient } from "@repo/db";
import type { RequestHandler } from "express";
import { getIdentity } from "../auth/middleware.js";
import { AppError } from "../http/errors.js";
import type { PermissionKey } from "./permissions.js";
import { resolvePrincipal, type Principal } from "./principal.js";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace -- Express' documented augmentation point
  namespace Express {
    interface Request {
      /** Set only by `loadPrincipal`, after privileged authentication. */
      principal?: Principal;
    }
  }
}

export const forbidden = () =>
  new AppError(403, "FORBIDDEN", "You do not have permission for this action.");

/**
 * Mounted after `requireAuthentication(privilegedVerifier)`. Loads the
 * caller's internal user and effective permissions from the database for
 * THIS request (no cache; see principal.ts).
 */
export function loadPrincipal(db: DatabaseClient): RequestHandler {
  return async (req, _res, next) => {
    try {
      const identity = getIdentity(req, "privileged");
      req.principal = await resolvePrincipal(db, identity);
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function getPrincipal(req: { principal?: Principal }): Principal {
  if (req.principal === undefined) {
    throw new Error("Route expected a principal; mount loadPrincipal first");
  }
  return req.principal;
}

/**
 * Route-level check. The services check again (defence in depth), so a
 * route without this middleware still cannot act without the permission.
 */
export function requirePermission(permission: PermissionKey): RequestHandler {
  return (req, _res, next) => {
    const principal = getPrincipal(req);
    if (!principal.permissions.has(permission)) {
      req.log.warn(
        { permission, userId: principal.userId },
        "Permission denied",
      );
      next(forbidden());
      return;
    }
    next();
  };
}

/** Passes when the caller holds at least one of the permissions. */
export function requireAnyPermission(
  ...permissions: PermissionKey[]
): RequestHandler {
  return (req, _res, next) => {
    const principal = getPrincipal(req);
    if (!permissions.some((p) => principal.permissions.has(p))) {
      req.log.warn(
        { permissions, userId: principal.userId },
        "Permission denied",
      );
      next(forbidden());
      return;
    }
    next();
  };
}
