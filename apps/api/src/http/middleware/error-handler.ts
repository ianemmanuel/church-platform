import type { ApiErrorResponse } from "@repo/types";
import type { ErrorRequestHandler, RequestHandler } from "express";
import { AppError, NotFoundError } from "../errors.js";

/** Converts unmatched routes into a 404 handled by the error handler. */
export const notFoundHandler: RequestHandler = (_req, _res, next) => {
  next(new NotFoundError());
};

/**
 * Errors raised by Express' own middleware (for example the JSON body
 * parser) carry an HTTP status and `expose` flag from the http-errors package.
 */
function isExposableHttpError(
  error: unknown,
): error is { status: number; expose: true; message: string } {
  return (
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    typeof error.status === "number" &&
    "expose" in error &&
    error.expose === true
  );
}

/**
 * Central error handler: every error leaves the API in the same
 * ApiErrorResponse shape, and unexpected errors are logged with full detail
 * but returned to the client without internals.
 */
export const errorHandler: ErrorRequestHandler = (error, req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  // Request IDs are generated as UUID strings in app.ts (pino-http genReqId).
  const requestId = typeof req.id === "string" ? req.id : "unknown";
  let status = 500;
  let body: ApiErrorResponse = {
    error: {
      code: "INTERNAL_SERVER_ERROR",
      message: "An unexpected error occurred.",
      requestId,
    },
  };

  if (error instanceof AppError) {
    status = error.statusCode;
    body = {
      error: {
        code: error.code,
        message: error.message,
        requestId,
        ...(error.details === undefined ? {} : { details: error.details }),
      },
    };
  } else if (isExposableHttpError(error)) {
    status = error.status;
    body = {
      error: {
        code: status === 413 ? "PAYLOAD_TOO_LARGE" : "BAD_REQUEST",
        message: error.message,
        requestId,
      },
    };
  }

  // AppErrors are deliberate responses, already logged where they arose.
  if (status >= 500 && !(error instanceof AppError)) {
    req.log.error({ err: error }, "Unhandled error while processing request");
  }

  res.status(status).json(body);
};
