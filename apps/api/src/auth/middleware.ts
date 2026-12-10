import type { RequestHandler, Response } from "express";
import { AppError } from "../http/errors.js";
import {
  TokenRejectedError,
  type ClerkSessionVerifier,
} from "./clerk-verifier.js";
import type { AuthenticatedIdentity, IdentityDomain } from "./identity.js";

const BEARER_PATTERN =
  /^Bearer ([A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+)$/;

function unauthenticated(res: Response): AppError {
  // RFC 6750: tell the client a bearer token is required, but not why it failed.
  res.setHeader("WWW-Authenticate", 'Bearer realm="church-platform"');
  return new AppError(
    401,
    "UNAUTHENTICATED",
    "A valid session token is required.",
  );
}

/**
 * Requires a bearer token verified by THIS verifier's Clerk instance.
 *
 * The trusted instance is chosen by the route the middleware is mounted on,
 * never by anything the client sends. A token from the other instance fails
 * signature or issuer verification and is rejected with 401.
 */
export function requireAuthentication(
  verifier: ClerkSessionVerifier,
): RequestHandler {
  return async (req, res, next) => {
    const header = req.headers.authorization;
    const match = header === undefined ? null : BEARER_PATTERN.exec(header);
    const token = match?.[1];

    if (token === undefined) {
      req.log.debug(
        {
          domain: verifier.domain,
          reason:
            header === undefined
              ? "missing-token"
              : "malformed-authorization-header",
        },
        "Authentication failed",
      );
      next(unauthenticated(res));
      return;
    }

    try {
      req.identity = await verifier.verify(token);
      next();
    } catch (error) {
      if (error instanceof TokenRejectedError) {
        if (error.kind === "unavailable") {
          req.log.error(
            { domain: verifier.domain, reason: error.reason },
            "Token verification unavailable",
          );
          next(
            new AppError(
              503,
              "AUTHENTICATION_UNAVAILABLE",
              "Authentication is temporarily unavailable.",
            ),
          );
          return;
        }
        req.log.warn(
          { domain: verifier.domain, reason: error.reason },
          "Authentication failed",
        );
        next(unauthenticated(res));
        return;
      }
      next(error);
    }
  };
}

/**
 * Returns the verified identity for a route protected by
 * `requireAuthentication`, asserting the expected domain. A missing or
 * mismatched identity is a server wiring bug, so it fails as a 500.
 */
export function getIdentity(
  req: { identity?: AuthenticatedIdentity | undefined },
  domain: IdentityDomain,
): AuthenticatedIdentity {
  const identity = req.identity;
  if (identity?.domain !== domain) {
    throw new Error(
      `Route expected a verified ${domain} identity; check that requireAuthentication is mounted`,
    );
  }
  return identity;
}
