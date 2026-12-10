import type { IdentityResponse } from "@repo/types";
import { Router } from "express";
import type { ClerkSessionVerifier } from "../../auth/clerk-verifier.js";
import { getIdentity, requireAuthentication } from "../../auth/middleware.js";
import type { IdentityDomain } from "../../auth/identity.js";

/**
 * `GET /identity` for one identity domain: returns the verified, non-sensitive
 * session facts. It proves which Clerk instance authenticated the caller. It
 * is not an authorization check and grants nothing.
 */
export function createIdentityRouter(
  verifier: ClerkSessionVerifier,
  domain: IdentityDomain,
): Router {
  if (verifier.domain !== domain) {
    throw new Error(
      `Identity router for ${domain} was given a ${verifier.domain} verifier`,
    );
  }

  const router = Router();
  router.use(requireAuthentication(verifier));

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

  return router;
}
