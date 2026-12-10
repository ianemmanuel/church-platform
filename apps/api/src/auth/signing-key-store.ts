import { createPublicKey, type JsonWebKey } from "node:crypto";
import type { IdentityDomain } from "./identity.js";
import { TokenRejectedError } from "./token-errors.js";

/** Clerk's Backend API. Fixed in code: never taken from a request or token. */
const CLERK_API_URL = "https://api.clerk.com";
/** Pinned Backend API version (matches the installed @clerk/backend). */
const CLERK_API_VERSION_HEADER = "2026-05-12";

const MAX_JWKS_BYTES = 64 * 1024;
const MAX_KEYS = 20;
const MIN_RSA_MODULUS_BITS = 2048;

export interface SigningKeyStoreOptions {
  domain: IdentityDomain;
  /** Secret key of THIS Clerk instance; authorises the JWKS request. */
  secretKey: string;
  /** Tests only. Production always uses Clerk's Backend API. */
  apiUrl?: string;
  /** Minimum time between refreshes triggered by an unknown `kid`. */
  refreshCooldownMs?: number;
  /** Keys younger than this are used without contacting Clerk. */
  freshForMs?: number;
  /**
   * If a refresh fails, previously fetched keys stay usable this long after
   * their last successful fetch (rides out short Clerk outages). After that
   * verification reports `unavailable`.
   */
  maxStaleMs?: number;
  fetchTimeoutMs?: number;
  /** Tests only: injectable clock. */
  now?: () => number;
  /** Observability hook, called after every JWKS fetch attempt. No key material. */
  onRefresh?: (result: KeyRefreshResult) => void;
}

export type KeyRefreshResult =
  | { ok: true; domain: IdentityDomain; keyCount: number }
  | { ok: false; domain: IdentityDomain; reason: string };

export interface SigningKeyStore {
  readonly domain: IdentityDomain;
  /** Resolves to the PEM (SPKI) public key for `kid`, or rejects with TokenRejectedError. */
  getKey(kid: string): Promise<string>;
  /** Number of outbound JWKS requests started so far (diagnostics and tests). */
  readonly fetchCount: number;
}

class JwksFetchError extends Error {
  constructor(readonly reason: string) {
    super(`JWKS fetch failed: ${reason}`);
  }
}

function toPem(jwk: Record<string, unknown>): string | undefined {
  if (jwk["kty"] !== "RSA") return undefined;
  if (jwk["use"] !== undefined && jwk["use"] !== "sig") return undefined;
  if (jwk["alg"] !== undefined && jwk["alg"] !== "RS256") return undefined;
  try {
    const key = createPublicKey({
      key: { kty: "RSA", n: jwk["n"], e: jwk["e"] } as JsonWebKey,
      format: "jwk",
    });
    const bits = key.asymmetricKeyDetails?.modulusLength ?? 0;
    if (bits < MIN_RSA_MODULUS_BITS) return undefined;
    return key.export({ type: "spki", format: "pem" }).toString();
  } catch {
    return undefined;
  }
}

/**
 * Signing keys for ONE Clerk instance, fetched from Clerk's Backend API with
 * that instance's secret key.
 *
 * Replaces @clerk/backend's built-in JWKS loading, which refetches on every
 * unknown `kid` without a cooldown and without a timeout. Guarantees:
 *   - one store per instance: keys are never shared between instances;
 *   - a known, fresh key never causes a request to Clerk;
 *   - concurrent lookups share a single in-flight request (no refresh storm);
 *   - unknown `kid`s trigger at most one refresh per cooldown window, so an
 *     attacker cannot cause unbounded outbound requests;
 *   - fetch failures report `unavailable` (503), never `invalid` and never a
 *     pass: a key is only returned if Clerk actually published it.
 */
export function createSigningKeyStore(
  options: SigningKeyStoreOptions,
): SigningKeyStore {
  const apiUrl = (options.apiUrl ?? CLERK_API_URL).replace(/\/+$/, "");
  const refreshCooldownMs = options.refreshCooldownMs ?? 15_000;
  const freshForMs = options.freshForMs ?? 5 * 60_000;
  const maxStaleMs = options.maxStaleMs ?? 60 * 60_000;
  const fetchTimeoutMs = options.fetchTimeoutMs ?? 5_000;
  const now = options.now ?? Date.now;

  let keys = new Map<string, string>();
  let fetchedAt: number | undefined;
  let lastAttemptAt = Number.NEGATIVE_INFINITY;
  let lastFailure: string | undefined;
  let inFlight: Promise<void> | undefined;
  let fetchCount = 0;

  async function fetchKeys(): Promise<Map<string, string>> {
    fetchCount += 1;
    let response: Response;
    try {
      response = await fetch(`${apiUrl}/v1/jwks`, {
        headers: {
          Authorization: `Bearer ${options.secretKey}`,
          "Clerk-API-Version": CLERK_API_VERSION_HEADER,
          Accept: "application/json",
        },
        redirect: "error",
        signal: AbortSignal.timeout(fetchTimeoutMs),
      });
    } catch {
      throw new JwksFetchError("jwk-remote-failed-to-load");
    }
    if (response.status === 401 || response.status === 403) {
      throw new JwksFetchError("secret-key-invalid");
    }
    if (!response.ok) {
      throw new JwksFetchError("jwk-remote-failed-to-load");
    }
    const text = await response.text();
    if (text.length > MAX_JWKS_BYTES) {
      throw new JwksFetchError("jwk-remote-invalid");
    }
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      throw new JwksFetchError("jwk-remote-invalid");
    }
    const list =
      typeof body === "object" && body !== null && "keys" in body
        ? body.keys
        : undefined;
    if (!Array.isArray(list)) throw new JwksFetchError("jwk-remote-invalid");

    const result = new Map<string, string>();
    for (const item of list.slice(0, MAX_KEYS)) {
      if (typeof item !== "object" || item === null) continue;
      const jwk = item as Record<string, unknown>;
      const kid = jwk["kid"];
      if (typeof kid !== "string" || kid === "") continue;
      const pem = toPem(jwk);
      if (pem !== undefined) result.set(kid, pem);
    }
    if (result.size === 0) throw new JwksFetchError("jwk-remote-missing");
    return result;
  }

  function refresh(): Promise<void> {
    inFlight ??= (async () => {
      lastAttemptAt = now();
      try {
        keys = await fetchKeys();
        fetchedAt = now();
        lastFailure = undefined;
        options.onRefresh?.({
          ok: true,
          domain: options.domain,
          keyCount: keys.size,
        });
      } catch (error) {
        // Keep previously fetched keys; usability is bounded by maxStaleMs.
        lastFailure =
          error instanceof JwksFetchError
            ? error.reason
            : "jwk-remote-failed-to-load";
        options.onRefresh?.({
          ok: false,
          domain: options.domain,
          reason: lastFailure,
        });
      }
    })().finally(() => {
      inFlight = undefined;
    });
    return inFlight;
  }

  return {
    domain: options.domain,
    get fetchCount() {
      return fetchCount;
    },

    async getKey(kid: string): Promise<string> {
      const isFresh = () =>
        fetchedAt !== undefined && now() - fetchedAt < freshForMs;
      const isUsable = () =>
        fetchedAt !== undefined && now() - fetchedAt < maxStaleMs;

      const cached = keys.get(kid);
      if (cached !== undefined && isFresh()) return cached;

      // Unknown kid or stale cache: refresh, unless a refresh is already
      // running (join it) or one started within the cooldown window.
      if (inFlight !== undefined) {
        await inFlight;
      } else if (now() - lastAttemptAt >= refreshCooldownMs) {
        await refresh();
      }

      const key = keys.get(kid);
      if (key !== undefined && isUsable()) return key;

      if (lastFailure !== undefined || !isUsable()) {
        // We could not ask Clerk, so we cannot say the token is bad: 503.
        throw new TokenRejectedError(
          "unavailable",
          lastFailure ?? "jwk-remote-failed-to-load",
        );
      }
      // Clerk answered recently and does not publish this kid.
      throw new TokenRejectedError("invalid", "jwk-kid-mismatch");
    },
  };
}
