import type { IdentityResponse } from "@repo/types";
import { Router, type RequestHandler } from "express";
import type { ClerkSessionVerifier } from "../../auth/clerk-verifier.js";
import { getIdentity, requireAuthentication } from "../../auth/middleware.js";
import type { IdentityDomain } from "../../auth/identity.js";
import type { FailedAuthLimiter } from "../rate-limit/limiters.js";

/**
 * `GET /identity` for one identity domain: returns the verified, non-sensitive
 * session facts. It proves which Clerk instance authenticated the caller. It
 * is not an authorization check and grants nothing.
 */
export interface IdentityRouterLimits {
  /** Per-IP limit on failed authentication, applied around verification. */
  failedAuthentication: FailedAuthLimiter;
  /** Run after verification (keyed by the verified identity). */
  afterAuthentication: RequestHandler[];
}

export function createIdentityRouter(
  verifier: ClerkSessionVerifier,
  domain: IdentityDomain,
  limits: IdentityRouterLimits,
  /** Further routes for this domain, mounted behind the same authentication. */
  routes?: Router,
): Router {
  if (verifier.domain !== domain) {
    throw new Error(
      `Identity router for ${domain} was given a ${verifier.domain} verifier`,
    );
  }

  const router = Router();
  router.use(
    limits.failedAuthentication.block,
    requireAuthentication(verifier),
    limits.failedAuthentication.count,
    ...limits.afterAuthentication,
  );

  router.get("/identity", (req, res) => {
    const identity = getIdentity(req, domain);
    const body: IdentityResponse = {
      domain: identity.domain,
      issuer: identity.issuer,
      subject: identity.subject,
      sessionId: identity.sessionId,
      expiresAt: identity.expiresAt.toISOString(),
    };
    res.set("Cache-Control", "no-store").json(body);
  });
  if (routes !== undefined) router.use(routes);

  return router;
}
