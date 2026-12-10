import type { IdentityDomain } from "@repo/types";

export type { IdentityDomain };

/**
 * Verified facts about the caller, produced only by a ClerkSessionVerifier.
 *
 * This is authentication, not authorization. It carries no roles or
 * permissions and must not be used to infer them. In Phase 3 the pair
 * (issuer, subject) is mapped to an internal user record. `subject` alone is
 * NOT a unique key, because each Clerk instance has its own user ID space.
 */
export interface AuthenticatedIdentity {
  domain: IdentityDomain;
  provider: "clerk";
  /** `iss`: the trusted Clerk instance that issued and signed the token. */
  issuer: string;
  /** `sub`: Clerk user ID, unique only within `issuer`. */
  subject: string;
  /** `sid`: Clerk session ID. */
  sessionId: string;
  /** `azp`: frontend origin the token was minted for. */
  authorizedParty: string;
  issuedAt: Date;
  expiresAt: Date;
  /**
   * `fva`: minutes since the first and second factor were last verified
   * (second is -1 if never). Lets later phases require recent MFA for
   * sensitive privileged operations.
   */
  factorVerificationAge?: {
    firstFactorMinutes: number;
    secondFactorMinutes: number;
  };
  /** Present when a Clerk dashboard user is impersonating `subject` (public domain only). */
  impersonatorSubject?: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace -- Express' documented augmentation point
  namespace Express {
    interface Request {
      /** Set only by `requireAuthentication` after successful verification. */
      identity?: AuthenticatedIdentity;
    }
  }
}
