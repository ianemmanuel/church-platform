/**
 * HTTP-level authentication tests: the real Express app, real middleware and
 * Clerk's real verifyToken, with locally generated stand-in Clerk instances.
 * No database is needed: the identity routes never touch it.
 */
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { Writable } from "node:stream";
import { after, before, describe, it } from "node:test";
import type { DatabaseClient } from "@repo/db";
import type { ApiErrorResponse, IdentityResponse } from "@repo/types";
import { createApp } from "../app.js";
import { createLogger } from "../infrastructure/logger.js";
import {
  generousRateLimits,
  unconfiguredWebhooks,
  unusedIdentitySync,
} from "../test-support/app-fixtures.js";
import {
  createFakeClerkInstance,
  mintToken,
  startFakeClerkBackendApi,
} from "../test-support/clerk-fixtures.js";
import { createClerkSessionVerifier } from "./clerk-verifier.js";

const WEB = "http://localhost:3000";
const ADMIN = "http://localhost:3001";

const publicInstance = createFakeClerkInstance("public");
const adminInstance = createFakeClerkInstance("admin");

const logLines: string[] = [];
const logSink = new Writable({
  write(chunk: Buffer, _encoding, callback) {
    logLines.push(chunk.toString("utf8"));
    callback();
  },
});

// The identity routes never use the database; health routes are not exercised here.
const unusedDb = {} as DatabaseClient;

let server: Server;
let baseUrl: string;
let unavailableServer: Server;
let unavailableUrl: string;

function listen(app: ReturnType<typeof createApp>): Promise<[Server, string]> {
  return new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => {
      resolve([s, `http://127.0.0.1:${(s.address() as AddressInfo).port}`]);
    });
  });
}

async function get(
  url: string,
  token?: string,
  headers: Record<string, string> = {},
) {
  const response = await fetch(url, {
    headers: {
      ...headers,
      ...(token === undefined ? {} : { Authorization: `Bearer ${token}` }),
    },
  });
  return { response, text: await response.text() };
}

before(async () => {
  const logger = createLogger(
    { NODE_ENV: "test", LOG_LEVEL: "debug" },
    logSink,
  );
  const app = createApp({
    logger,
    db: unusedDb,
    trustProxy: false,
    rateLimits: generousRateLimits,
    identitySync: unusedIdentitySync,
    webhooks: unconfiguredWebhooks,
    corsAllowedOrigins: [WEB, ADMIN],
    publicVerifier: createClerkSessionVerifier({
      domain: "public",
      issuer: publicInstance.issuer,
      jwtKey: publicInstance.jwtKey,
      authorizedParties: [WEB],
    }),
    privilegedVerifier: createClerkSessionVerifier({
      domain: "privileged",
      issuer: adminInstance.issuer,
      jwtKey: adminInstance.jwtKey,
      authorizedParties: [ADMIN],
    }),
  });
  [server, baseUrl] = await listen(app);

  // A second app whose privileged verifier cannot reach Clerk's Backend API.
  const brokenApi = await startFakeClerkBackendApi([]);
  await brokenApi.close();
  const unavailableApp = createApp({
    logger,
    db: unusedDb,
    trustProxy: false,
    rateLimits: generousRateLimits,
    identitySync: unusedIdentitySync,
    webhooks: unconfiguredWebhooks,
    corsAllowedOrigins: [],
    publicVerifier: createClerkSessionVerifier({
      domain: "public",
      issuer: publicInstance.issuer,
      jwtKey: publicInstance.jwtKey,
      authorizedParties: [WEB],
    }),
    privilegedVerifier: createClerkSessionVerifier({
      domain: "privileged",
      issuer: adminInstance.issuer,
      secretKey: adminInstance.secretKey,
      authorizedParties: [ADMIN],
      apiUrl: brokenApi.url,
    }),
  });
  [unavailableServer, unavailableUrl] = await listen(unavailableApp);
});

after(async () => {
  await Promise.all(
    [server, unavailableServer].map(
      (s) => new Promise<void>((resolve) => s.close(() => resolve())),
    ),
  );
});

describe("GET /v1/public/identity (public Clerk instance only)", () => {
  it("accepts a valid public token and returns minimal verified identity", async () => {
    const { response, text } = await get(
      `${baseUrl}/v1/public/identity`,
      mintToken(publicInstance, WEB, {
        claims: { sub: "user_member1", sid: "sess_member1" },
      }),
    );
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const body = JSON.parse(text) as IdentityResponse;
    assert.deepEqual(Object.keys(body).sort(), [
      "domain",
      "expiresAt",
      "issuer",
      "sessionId",
      "subject",
    ]);
    assert.equal(body.domain, "public");
    assert.equal(body.issuer, publicInstance.issuer);
    assert.equal(body.subject, "user_member1");
  });

  it("rejects a privileged token", async () => {
    const { response } = await get(
      `${baseUrl}/v1/public/identity`,
      mintToken(adminInstance, WEB),
    );
    assert.equal(response.status, 401);
  });
});

describe("GET /v1/admin/identity (privileged Clerk instance only)", () => {
  it("accepts a valid privileged token", async () => {
    const { response, text } = await get(
      `${baseUrl}/v1/admin/identity`,
      mintToken(adminInstance, ADMIN),
    );
    assert.equal(response.status, 200);
    const body = JSON.parse(text) as IdentityResponse;
    assert.equal(body.domain, "privileged");
    assert.equal(body.issuer, adminInstance.issuer);
  });

  it("rejects a public token, even one minted for the admin origin", async () => {
    for (const azp of [WEB, ADMIN]) {
      const { response } = await get(
        `${baseUrl}/v1/admin/identity`,
        mintToken(publicInstance, azp),
      );
      assert.equal(response.status, 401);
    }
  });

  it("ignores client attempts to pick the identity provider", async () => {
    const { response } = await get(
      `${baseUrl}/v1/admin/identity`,
      mintToken(publicInstance, ADMIN),
      {
        Origin: ADMIN,
        "X-Identity-Domain": "privileged",
        "X-Clerk-Instance": "admin",
      },
    );
    assert.equal(response.status, 401);
  });
});

describe("rejections", () => {
  const cases: Array<[string, () => string | undefined]> = [
    ["no token", () => undefined],
    [
      "expired token",
      () => {
        const past = Math.floor(Date.now() / 1000) - 600;
        return mintToken(adminInstance, ADMIN, {
          claims: { iat: past, nbf: past, exp: past + 60 },
        });
      },
    ],
    [
      "invalid signature",
      () =>
        mintToken(adminInstance, ADMIN, {
          signWith: createFakeClerkInstance("forger").privateKey,
        }),
    ],
    ["wrong authorized party", () => mintToken(adminInstance, WEB)],
  ];

  for (const [name, makeToken] of cases) {
    it(`returns 401 with the standard envelope for: ${name}`, async () => {
      const { response, text } = await get(
        `${baseUrl}/v1/admin/identity`,
        makeToken(),
      );
      assert.equal(response.status, 401);
      assert.match(response.headers.get("www-authenticate") ?? "", /^Bearer /);
      const body = JSON.parse(text) as ApiErrorResponse;
      assert.equal(body.error.code, "UNAUTHENTICATED");
      assert.equal(body.error.requestId, response.headers.get("x-request-id"));
    });
  }

  it("rejects non-bearer and malformed Authorization headers", async () => {
    for (const header of [
      "Basic dXNlcjpwYXNz",
      "Bearer",
      "Bearer not.a",
      `bearer ${mintToken(adminInstance, ADMIN)}`,
    ]) {
      const response = await fetch(`${baseUrl}/v1/admin/identity`, {
        headers: { Authorization: header },
      });
      assert.equal(response.status, 401, header);
    }
  });

  it("does not accept tokens from the URL", async () => {
    const token = mintToken(adminInstance, ADMIN);
    const { response } = await get(
      `${baseUrl}/v1/admin/identity?token=${token}&__session=${token}`,
    );
    assert.equal(response.status, 401);
  });

  it("returns 503 (not 200, not 401) when the verifier cannot reach Clerk", async () => {
    const { response, text } = await get(
      `${unavailableUrl}/v1/admin/identity`,
      mintToken(adminInstance, ADMIN),
    );
    assert.equal(response.status, 503);
    assert.equal(
      (JSON.parse(text) as ApiErrorResponse).error.code,
      "AUTHENTICATION_UNAVAILABLE",
    );
  });
});

describe("CORS", () => {
  it("allows listed origins to read responses, without credentials", async () => {
    const { response } = await get(`${baseUrl}/v1/public/identity`, undefined, {
      Origin: WEB,
    });
    assert.equal(response.headers.get("access-control-allow-origin"), WEB);
    assert.equal(
      response.headers.get("access-control-allow-credentials"),
      null,
    );
  });

  it("answers preflight for the Authorization header from listed origins only", async () => {
    const preflight = (origin: string) =>
      fetch(`${baseUrl}/v1/admin/identity`, {
        method: "OPTIONS",
        headers: {
          Origin: origin,
          "Access-Control-Request-Method": "GET",
          "Access-Control-Request-Headers": "authorization",
        },
      });
    const allowed = await preflight(ADMIN);
    assert.equal(allowed.headers.get("access-control-allow-origin"), ADMIN);
    assert.match(
      allowed.headers.get("access-control-allow-headers") ?? "",
      /authorization/i,
    );
    const denied = await preflight("https://evil.example");
    assert.equal(denied.headers.get("access-control-allow-origin"), null);
  });

  it("is not access control: a listed origin without a valid token is still rejected", async () => {
    const { response } = await get(`${baseUrl}/v1/admin/identity`, undefined, {
      Origin: ADMIN,
    });
    assert.equal(response.status, 401);
  });
});

describe("secret handling", () => {
  it("never writes tokens or key material to logs or responses", async () => {
    const token = mintToken(publicInstance, WEB);
    const forged = mintToken(adminInstance, ADMIN, {
      signWith: publicInstance.privateKey,
    });
    const ok = await get(`${baseUrl}/v1/public/identity`, token);
    const bad = await get(`${baseUrl}/v1/admin/identity`, forged);
    assert.equal(ok.response.status, 200);
    assert.equal(bad.response.status, 401);

    const logs = logLines.join("");
    assert.ok(logs.length > 0, "expected request logs");
    assert.ok(
      logs.includes('"authorization":"[redacted]"'),
      "authorization header must be redacted",
    );

    for (const secret of [
      token,
      forged,
      publicInstance.secretKey,
      adminInstance.secretKey,
    ]) {
      const signature = secret.split(".").at(-1) ?? secret;
      assert.ok(!logs.includes(signature), "secret material found in logs");
      assert.ok(
        !ok.text.includes(signature) && !bad.text.includes(signature),
        "secret material found in response",
      );
    }
    assert.ok(!logs.includes("BEGIN PUBLIC KEY"));
  });
});
