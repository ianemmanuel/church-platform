/** Small helpers shared by route modules. */
import type { NextFunction, Request, Response } from "express";
import { z } from "zod";
import { forbidden } from "../authorization/middleware.js";
import { AuthorizationError } from "../authorization/principal.js";
import { AppError, NotFoundError } from "./errors.js";

export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new AppError(400, "INVALID_REQUEST", "The request is not valid.");
  }
  return result.data;
}

const uuid = z.uuid();
/** Path ids that are not UUIDs cannot exist. */
export function uuidParam(req: Request, name: string): string {
  const result = uuid.safeParse(req.params[name]);
  if (!result.success) throw new NotFoundError();
  return result.data;
}

const slug = z
  .string()
  .max(100)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
export function slugParam(req: Request, name = "slug"): string {
  const result = slug.safeParse(req.params[name]);
  if (!result.success) throw new NotFoundError();
  return result.data;
}

export const NO_STORE = "no-store";

/** Runs a handler and writes its result; refusals become API errors. */
export const respond =
  (
    handler: (req: Request, res: Response) => Promise<unknown>,
    cache: string = NO_STORE,
  ) =>
  (req: Request, res: Response, next: NextFunction) => {
    // Set before running, so error responses carry it too.
    res.set("Cache-Control", cache);
    (async () => handler(req, res))().then(
      (body) => {
        res.json(body ?? { ok: true });
      },
      (error: unknown) => {
        res.set("Cache-Control", NO_STORE);
        if (error instanceof AuthorizationError) {
          req.log.warn(
            { permission: error.permission },
            "Permission denied by service",
          );
          next(forbidden());
        } else next(error);
      },
    );
  };
