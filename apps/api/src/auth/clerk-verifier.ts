import { verifyToken } from "@clerk/backend";
import { TokenVerificationError } from "@clerk/backend/errors";
import type { AuthenticatedIdentity, IdentityDomain } from "./identity.js";

/** Trust configuration for exactly one Clerk instance. */
export interface ClerkInstanceConfig {
  domain: IdentityDomain;
  /** Expected `iss`: the instance's Frontend API URL. Required. */
  issuer: string;
  /** Secret key, used to fetch this instance's JWKS from the Clerk Backend API. */
  secretKey?: string | undefined;
  /** PEM public key for networkless verification. Preferred when set. */
  jwtKey?: string | undefined;
  /** Frontend origins allowed in the `azp` claim. Must be non-empty. */
  authorizedParties: string[];
  /**
   * Clerk Backend API base URL. Tests only: production always uses Clerk's
   * default. Not configurable through the environment.
   */
  apiUrl?: string;
}

/**
 * Why verification failed. `unavailable` means the verifier could not reach
 * or use Clerk's signing keys (an operational problem, not a bad token).
 */
export type VerificationFailureKind = "invalid" | "unavailable";

export class TokenRejectedError extends Error {
  readonly kind: VerificationFailureKind;
  /** Machine-readable reason for logs. Never contains the token. */
  readonly reason: string;

  constructor(kind: VerificationFailureKind, reason: string) {
    super(`Token rejected: ${reason}`);
    this.name = "TokenRejectedError";
    this.kind = kind;
    this.reason = reason;
  }
}

export interface ClerkSessionVerifier {
  readonly domain: IdentityDomain;
  /** Resolves with the verified identity or rejects with TokenRejectedError. */
  verify(token: string): Promise<AuthenticatedIdentity>;
}

/**
 * JWT header `cat` of Clerk session tokens. verifyToken() also accepts JWT
 * template tokens (custom claims and lifetimes configured in the dashboard);
 * only genuine session tokens count as authentication here.
 */
const CLERK_SESSION_TOKEN_CATEGORY = "cl_B7d4PD111AAA";

function readHeaderCategory(token: string): unknown {
  // Only called AFTER the signature has been verified.
  const [encodedHeader = ""] = token.split(".");
  try {
    const header: unknown = JSON.parse(
      Buffer.from(encodedHeader, "base64url").toString("utf8"),
    );
    return typeof header === "object" && header !== null && "cat" in header
      ? header.cat
      : undefined;
  } catch {
    return undefined;
  }
}

/** Reasons that indicate the verifier, not the token, is at fault. */
const UNAVAILABLE_REASONS = new Set<string>([
  "jwk-remote-failed-to-load",
  "jwk-remote-invalid",
  "jwk-failed-to-resolve",
  "secret-key-invalid",
]);

function isNumberPair(value: unknown): value is [number, number] {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    typeof value[0] === "number" &&
    typeof value[1] === "number"
  );
}

/**
 * Creates a verifier bound to ONE Clerk instance.
 *
 * Each instance is pinned three ways, all fixed by server configuration and
 * never by anything in the request:
 *   1. signature: only this instance's keys (its jwtKey, or the JWKS fetched
 *      with its own secret key) are trusted;
 *   2. issuer: `iss` must equal this instance's Frontend API URL;
 *   3. authorized party: `azp` must be one of this domain's frontend origins.
 * Clerk's verifyToken also enforces `exp`, `nbf`, `iat` (with clock skew),
 * `sub`, the JWT header type and the signing algorithm, and rejects non-session
 * tokens (OAuth, M2M).
 */
export function createClerkSessionVerifier(
  config: ClerkInstanceConfig,
): ClerkSessionVerifier {
  if (config.issuer.trim() === "") {
    throw new Error(`Clerk ${config.domain} verifier: issuer is required`);
  }
  if (config.secretKey === undefined && config.jwtKey === undefined) {
    throw new Error(
      `Clerk ${config.domain} verifier: a secret key or JWT public key is required`,
    );
  }
  if (config.authorizedParties.length === 0) {
    throw new Error(
      `Clerk ${config.domain} verifier: at least one authorized party is required`,
    );
  }

  const options: Parameters<typeof verifyToken>[1] = {
    issuer: config.issuer,
    authorizedParties: [...config.authorizedParties],
    ...(config.jwtKey === undefined ? {} : { jwtKey: config.jwtKey }),
    ...(config.secretKey === undefined ? {} : { secretKey: config.secretKey }),
    ...(config.apiUrl === undefined ? {} : { apiUrl: config.apiUrl }),
  };

  return {
    domain: config.domain,

    async verify(token: string): Promise<AuthenticatedIdentity> {
      let claims: Awaited<ReturnType<typeof verifyToken>>;
      try {
        // The public verifyToken throws TokenVerificationError on failure.
        claims = await verifyToken(token, options);
      } catch (error) {
        if (error instanceof TokenVerificationError) {
          throw new TokenRejectedError(
            UNAVAILABLE_REASONS.has(error.reason) ? "unavailable" : "invalid",
            error.reason,
          );
        }
        // Anything else (e.g. a network failure fetching the JWKS) is an
        // operational fault. Still rejected, but reported as unavailable.
        throw new TokenRejectedError("unavailable", "verification-error");
      }

      if (readHeaderCategory(token) !== CLERK_SESSION_TOKEN_CATEGORY) {
        throw new TokenRejectedError("invalid", "not-a-session-token");
      }

      // Clerk issues tokens for sessions with unfinished tasks (e.g. MFA setup)
      // with sts=pending. Clerk treats them as signed out by default; so do we.
      if (claims.sts === "pending") {
        throw new TokenRejectedError("invalid", "session-pending");
      }
      if (typeof claims.sid !== "string" || claims.sid === "") {
        throw new TokenRejectedError("invalid", "missing-session-id");
      }
      if (typeof claims.azp !== "string") {
        // Unreachable while authorizedParties is non-empty; kept as a guard.
        throw new TokenRejectedError("invalid", "missing-authorized-party");
      }

      const impersonator =
        claims.act !== undefined && typeof claims.act.sub === "string"
          ? claims.act.sub
          : undefined;
      if (impersonator !== undefined && config.domain === "privileged") {
        // Privileged actions must be attributable to the real person.
        throw new TokenRejectedError("invalid", "impersonation-not-allowed");
      }

      const fva: unknown = claims.fva;

      return {
        domain: config.domain,
        provider: "clerk",
        issuer: claims.iss,
        subject: claims.sub,
        sessionId: claims.sid,
        authorizedParty: claims.azp,
        issuedAt: new Date(claims.iat * 1000),
        expiresAt: new Date(claims.exp * 1000),
        ...(isNumberPair(fva)
          ? {
              factorVerificationAge: {
                firstFactorMinutes: fva[0],
                secondFactorMinutes: fva[1],
              },
            }
          : {}),
        ...(impersonator === undefined
          ? {}
          : { impersonatorSubject: impersonator }),
      };
    },
  };
}
