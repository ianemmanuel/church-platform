import { verifyToken } from "@clerk/backend";
import { TokenVerificationError } from "@clerk/backend/errors";
import type { AuthenticatedIdentity, IdentityDomain } from "./identity.js";
import {
  createSigningKeyStore,
  type SigningKeyStoreOptions,
} from "./signing-key-store.js";
import { TokenRejectedError } from "./token-errors.js";

export {
  TokenRejectedError,
  type VerificationFailureKind,
} from "./token-errors.js";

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
  /** Tests only: signing-key cache tuning (cooldown, freshness, clock). */
  keyStore?: Omit<
    SigningKeyStoreOptions,
    "domain" | "secretKey" | "apiUrl" | "onRefresh"
  >;
  /** Called after every signing-key fetch attempt (for logging). */
  onKeyRefresh?: SigningKeyStoreOptions["onRefresh"];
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

/** Clerk session tokens are RS256 (2048- and 3072-bit keys). Nothing else is accepted. */
const EXPECTED_ALGORITHM = "RS256";
/** Clerk session tokens must fit in a cookie (~4 KB); anything far larger is rejected unparsed. */
const MAX_TOKEN_LENGTH = 8192;
const KID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;

/**
 * Reads the JWT header WITHOUT trusting it: it is used only to pick which of
 * this instance's keys to try and to refuse unexpected algorithms early. The
 * signature check that follows is what establishes trust.
 */
function readUnverifiedHeader(
  token: string,
): Record<string, unknown> | undefined {
  const [encodedHeader = ""] = token.split(".");
  try {
    const header: unknown = JSON.parse(
      Buffer.from(encodedHeader, "base64url").toString("utf8"),
    );
    return typeof header === "object" &&
      header !== null &&
      !Array.isArray(header)
      ? (header as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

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
 * The algorithm must be RS256. Clerk's verifyToken also enforces `exp`, `nbf`,
 * `iat` (with clock skew), `sub` and the JWT header type; this module then
 * requires the session-token category, an active (not pending) session and a
 * session ID, and refuses impersonation on the privileged domain.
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

  const authorizedParties = [...config.authorizedParties];
  const pinnedKey = config.jwtKey;
  // Without a pinned PEM key, keys come from this instance's own bounded
  // store. Clerk's verifyToken is then always given exactly one PEM key and
  // never fetches anything itself.
  const keyStore =
    pinnedKey === undefined && config.secretKey !== undefined
      ? createSigningKeyStore({
          ...config.keyStore,
          domain: config.domain,
          secretKey: config.secretKey,
          ...(config.apiUrl === undefined ? {} : { apiUrl: config.apiUrl }),
          ...(config.onKeyRefresh === undefined
            ? {}
            : { onRefresh: config.onKeyRefresh }),
        })
      : undefined;

  return {
    domain: config.domain,

    async verify(token: string): Promise<AuthenticatedIdentity> {
      if (token.length > MAX_TOKEN_LENGTH) {
        throw new TokenRejectedError("invalid", "token-too-large");
      }
      const header = readUnverifiedHeader(token);
      if (header === undefined) {
        throw new TokenRejectedError("invalid", "token-invalid");
      }
      if (header["alg"] !== EXPECTED_ALGORITHM) {
        throw new TokenRejectedError("invalid", "token-invalid-algorithm");
      }

      let jwtKey: string;
      if (pinnedKey !== undefined) {
        jwtKey = pinnedKey;
      } else {
        const kid = header["kid"];
        if (typeof kid !== "string" || !KID_PATTERN.test(kid)) {
          throw new TokenRejectedError("invalid", "token-invalid-kid");
        }
        if (keyStore === undefined) {
          throw new TokenRejectedError("unavailable", "no-verification-key");
        }
        jwtKey = await keyStore.getKey(kid);
      }

      let claims: Awaited<ReturnType<typeof verifyToken>>;
      try {
        // Signature (with this instance's key only), exp/nbf/iat with 5 s
        // skew, iss, azp, header typ and algorithm. Throws on failure.
        claims = await verifyToken(token, {
          jwtKey,
          issuer: config.issuer,
          authorizedParties,
        });
      } catch (error) {
        if (error instanceof TokenVerificationError) {
          throw new TokenRejectedError("invalid", error.reason);
        }
        // No network is involved here, so any other failure is unexpected;
        // it is still a rejection, never a pass.
        throw new TokenRejectedError("invalid", "token-verification-failed");
      }

      // From here on the header is covered by the verified signature.
      if (header["cat"] !== CLERK_SESSION_TOKEN_CATEGORY) {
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
