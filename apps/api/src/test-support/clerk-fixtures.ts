/**
 * TEST-ONLY helpers that stand in for a Clerk instance.
 *
 * Each FakeClerkInstance owns a freshly generated RSA key pair and mints
 * RS256 session tokens shaped like Clerk session tokens (v2 claims). The API's
 * real verifier (Clerk's own verifyToken) checks them: nothing in the
 * verification path is mocked. This directory is excluded from the
 * production build (tsconfig.build.json).
 */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import {
  createSign,
  generateKeyPairSync,
  randomBytes,
  type KeyObject,
} from "node:crypto";

export interface FakeClerkInstance {
  issuer: string;
  kid: string;
  /** PEM public key, the equivalent of CLERK_*_JWT_KEY. */
  jwtKey: string;
  /** Opaque test secret key (never a real Clerk key). */
  secretKey: string;
  privateKey: KeyObject;
  publicJwk: Record<string, unknown>;
}

export function createFakeClerkInstance(
  name: string,
  options: { modulusLength?: 2048 | 3072 } = {},
): FakeClerkInstance {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", {
    modulusLength: options.modulusLength ?? 2048,
  });
  const kid = `ins_test_${name}_${randomBytes(4).toString("hex")}`;
  return {
    issuer: `https://${name}.clerk.test.invalid`,
    kid,
    jwtKey: publicKey.export({ type: "spki", format: "pem" }).toString(),
    secretKey: `sk_test_${name}_${randomBytes(12).toString("hex")}`,
    privateKey,
    publicJwk: {
      ...publicKey.export({ format: "jwk" }),
      kid,
      alg: "RS256",
      use: "sig",
    },
  };
}

/**
 * A new signing key for the SAME instance (same issuer and secret key), as
 * after a key rotation in the Clerk dashboard.
 */
export function rotateFakeClerkKey(
  instance: FakeClerkInstance,
): FakeClerkInstance {
  const next = createFakeClerkInstance("rotated");
  return { ...next, issuer: instance.issuer, secretKey: instance.secretKey };
}

const b64url = (value: string | Buffer) =>
  Buffer.from(value).toString("base64url");

/** JWT header `cat` values used by Clerk (from @clerk/backend). */
export const CLERK_TOKEN_CATEGORY = {
  session: "cl_B7d4PD111AAA",
  jwtTemplate: "cl_B7d4PD222AAA",
  m2m: "cl_B7d4PD333AAA",
} as const;

export interface MintOptions {
  /** Signs with this key instead of the instance's own (forged signature). */
  signWith?: KeyObject;
  header?: Record<string, unknown>;
  /** Claim overrides; `undefined` removes the claim. */
  claims?: Record<string, unknown>;
  /** Seconds from now; negative for past. Defaults: iat=-10, nbf=-10, exp=+60. */
  expiresInSeconds?: number;
}

/** Mints a token signed with RS256, shaped like a Clerk v2 session token. */
export function mintToken(
  instance: FakeClerkInstance,
  azp: string,
  options: MintOptions = {},
): string {
  const now = Math.floor(Date.now() / 1000);
  const header: Record<string, unknown> = {
    alg: "RS256",
    typ: "JWT",
    kid: instance.kid,
    cat: CLERK_TOKEN_CATEGORY.session,
    ...options.header,
  };
  for (const [key, value] of Object.entries(header)) {
    if (value === undefined) Reflect.deleteProperty(header, key);
  }
  const claims: Record<string, unknown> = {
    iss: instance.issuer,
    sub: `user_${randomBytes(8).toString("hex")}`,
    sid: `sess_${randomBytes(8).toString("hex")}`,
    azp,
    iat: now - 10,
    nbf: now - 10,
    exp: now + (options.expiresInSeconds ?? 60),
    v: 2,
    sts: "active",
    fva: [3, -1],
    ...options.claims,
  };
  for (const [key, value] of Object.entries(claims)) {
    if (value === undefined) Reflect.deleteProperty(claims, key);
  }
  const signingInput = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(claims))}`;
  const signature = createSign("RSA-SHA256")
    .update(signingInput)
    .sign(options.signWith ?? instance.privateKey);
  return `${signingInput}.${b64url(signature)}`;
}

/**
 * Minimal stand-in for Clerk's Backend API JWKS endpoint (`GET /v1/jwks`).
 * Like Clerk, it returns ONLY the keys published for the instance that owns
 * the presented secret key, and 401 for unknown secret keys.
 */
export interface FakeClerkBackendApi {
  url: string;
  /** Total JWKS requests, or those made with one instance's secret key. */
  requests: (secretKey?: string) => number;
  /** Adds a key to the JWKS of the instance sharing `key.secretKey`. */
  publish: (key: FakeClerkInstance) => void;
  /** Simulates an outage: every request answers 503. */
  setFailing: (failing: boolean) => void;
  /** Delays every response (to hold requests in flight). */
  setDelayMs: (ms: number) => void;
  close: () => Promise<void>;
}

export async function startFakeClerkBackendApi(
  instances: FakeClerkInstance[],
): Promise<FakeClerkBackendApi> {
  const published = new Map<string, Record<string, unknown>[]>();
  const publish = (key: FakeClerkInstance) => {
    published.set(key.secretKey, [
      ...(published.get(key.secretKey) ?? []),
      key.publicJwk,
    ]);
  };
  instances.forEach(publish);
  const counts = new Map<string, number>();
  let total = 0;
  let failing = false;
  let delayMs = 0;

  const server: Server = createServer((req, res) => {
    total += 1;
    const secret = req.headers.authorization?.replace(/^Bearer /, "") ?? "";
    counts.set(secret, (counts.get(secret) ?? 0) + 1);
    const respond = () => {
      const keys = published.get(secret);
      if (failing) {
        res.writeHead(503).end();
      } else if (req.url !== "/v1/jwks" || keys === undefined) {
        res.writeHead(401, { "content-type": "application/json" });
        res.end(
          JSON.stringify({ errors: [{ code: "authentication_invalid" }] }),
        );
      } else {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ keys }));
      }
    };
    if (delayMs > 0) setTimeout(respond, delayMs);
    else respond();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    requests: (secretKey) =>
      secretKey === undefined ? total : (counts.get(secretKey) ?? 0),
    publish,
    setFailing: (value) => {
      failing = value;
    },
    setDelayMs: (ms) => {
      delayMs = ms;
    },
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}
