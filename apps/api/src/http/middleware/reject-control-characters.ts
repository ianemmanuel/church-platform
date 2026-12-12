import type { RequestHandler } from "express";
import { AppError } from "../errors.js";

// Encoded C0 controls and DEL, except tab, line feed and carriage return.
const ENCODED_CONTROL = /%(0[0-8bcef]|1[0-9a-f]|7f)/i;

/**
 * No path or query value legitimately holds a control character, and
 * PostgreSQL refuses NUL outright, which would surface as a server error.
 */
export const rejectControlCharacters: RequestHandler = (req, _res, next) => {
  if (ENCODED_CONTROL.test(req.originalUrl)) {
    next(
      new AppError(
        400,
        "INVALID_REQUEST",
        "The request contains characters that are not allowed.",
      ),
    );
    return;
  }
  next();
};
