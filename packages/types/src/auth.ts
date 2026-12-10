/**
 * Authentication contracts shared by the API and both frontends.
 *
 * There are two separate identity domains, each backed by its own Clerk
 * instance. They are never interchangeable.
 */

/** `public`: visitors and members (apps/web). `privileged`: owner, pastor, contributors (apps/admin). */
export type IdentityDomain = "public" | "privileged";

/**
 * Body of `GET /v1/public/identity` and `GET /v1/admin/identity`.
 *
 * Only verified, non-sensitive facts about the authenticated session.
 * This is authentication, not authorization: it says nothing about roles or
 * permissions.
 */
export interface IdentityResponse {
  domain: IdentityDomain;
  /** Issuer of the token: the trusted Clerk instance. Together with `subject` it identifies the external identity. */
  issuer: string;
  /** External (Clerk) user ID. Unique only within `issuer`. */
  subject: string;
  sessionId: string;
  /** ISO-8601 expiry of the verified session token. */
  expiresAt: string;
}
