/**
 * Layered rate limiting through the real Express app (in-memory counters,
 * locally generated Clerk-shaped tokens; no real Clerk calls).
 */
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Writable } from "node:stream";
import { afterEach, describe, it } from "node:test";
import type { DatabaseClient } from "@repo/db";
import type { ApiErrorResponse } from "@repo/types";
import { createApp } from "../../app.js";
import { createClerkSessionVerifier } from "../../auth/clerk-verifier.js";
import { createLogger } from "../../infrastructure/logger.js";
import {
  generousRateLimits,
  unconfiguredWebhooks,
  unusedIdentitySync,
} from "../../test-support/app-fixtures.js";
import {
  createFakeClerkInstance,
  mintToken,
} from "../../test-support/clerk-fixtures.js";
import type { RateLimitSettings } from "./limiters.js";

const WEB = "http://localhost:3000";
const ADMIN = "http://localhost:3001";
const publicInstance = createFakeClerkInstance("public");
const adminInstance = createFakeClerkInstance("admin");

const silent = new Writable({
  write(_chunk, _encoding, callback) {
    callback();
  },
});

let server: Server | undefined;

afterEach(async () => {
  const current = server;
  server = undefined;
  if (current !== undefined) {
    await new Promise<void>((resolve) => current.close(() => resolve()));
  }
});

async function startApp(options: {
  limits?: Partial<RateLimitSettings>;
  trustProxy?: false | number | string[];
}): Promise<string> {
  const app = createApp({
    logger: createLogger({ NODE_ENV: "test", LOG_LEVEL: "silent" }, silent),
    db: {} as DatabaseClient,
    corsAllowedOrigins: [WEB, ADMIN],
    trustProxy: options.trustProxy ?? false,
    rateLimits: { ...generousRateLimits, ...options.limits },
    identitySync: unusedIdentitySync,
    webhooks: unconfiguredWebhooks,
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
  return new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => {
      server = s;
      resolve(`http://127.0.0.1:${(s.address() as AddressInfo).port}`);
    });
  });
}

async function call(
  url: string,
  options: { token?: string; headers?: Record<string, string> } = {},
): Promise<Response> {
  return fetch(url, {
    headers: {
      ...options.headers,
      ...(options.token === undefined
        ? {}
        : { Authorization: `Bearer ${options.token}` }),
    },
  });
}

async function statuses(
  count: number,
  make: () => Promise<Response>,
): Promise<number[]> {
  const result: number[] = [];
  for (let i = 0; i < count; i += 1) {
    const response = await make();
    await response.body?.cancel();
    result.push(response.status);
  }
  return result;
}

const publicUser = (sub: string) =>
  mintToken(publicInstance, WEB, { claims: { sub } });
const adminUser = (sub: string) =>
  mintToken(adminInstance, ADMIN, { claims: { sub } });

describe("429 responses", () => {
  it("use the standard error envelope, RateLimit headers and Retry-After", async () => {
    const base = await startApp({ limits: { globalPerMinute: 3 } });
    assert.deepEqual(
      await statuses(3, () => call(`${base}/v1/unknown`)),
      [404, 404, 404],
    );
    const limited = await call(`${base}/v1/unknown`, {
      headers: { Origin: WEB },
    });
    assert.equal(limited.status, 429);
    const body = (await limited.json()) as ApiErrorResponse;
    assert.equal(body.error.code, "RATE_LIMITED");
    assert.equal(body.error.requestId, limited.headers.get("x-request-id"));
    assert.match(
      limited.headers.get("ratelimit-policy") ?? "",
      /"global"; ?q=3; ?w=60/,
    );
    assert.match(
      limited.headers.get("ratelimit") ?? "",
      /"global"; ?r=0; ?t=\d+/,
    );
    assert.ok(Number(limited.headers.get("retry-after")) > 0);
    assert.equal(
      limited.headers.get("access-control-allow-origin"),
      WEB,
      "browsers can read the 429",
    );
    assert.doesNotMatch(JSON.stringify(body), /store|express|memory|postgres/i);
  });

  it("never applies to health probes", async () => {
    const base = await startApp({ limits: { globalPerMinute: 2 } });
    const results = await statuses(10, () => call(`${base}/health`));
    assert.ok(results.every((status) => status === 200));
  });
});

describe("route policies", () => {
  it("privileged routes are limited more strictly than public routes", async () => {
    const base = await startApp({
      limits: { publicPerMinute: 6, adminPerMinute: 3 },
    });
    assert.deepEqual(
      await statuses(4, () =>
        call(`${base}/v1/admin/identity`, { token: adminUser("user_a") }),
      ),
      [200, 200, 200, 429],
    );
    assert.deepEqual(
      await statuses(7, () =>
        call(`${base}/v1/public/identity`, { token: publicUser("user_p") }),
      ),
      [200, 200, 200, 200, 200, 200, 429],
    );
  });

  it("counts failed authentication per IP and blocks further attempts", async () => {
    const base = await startApp({
      limits: {
        publicAuthFailuresPer15Minutes: 5,
        adminAuthFailuresPer15Minutes: 3,
      },
    });
    const forged = mintToken(adminInstance, ADMIN, {
      signWith: publicInstance.privateKey,
    });
    assert.deepEqual(
      await statuses(3, () =>
        call(`${base}/v1/admin/identity`, { token: forged }),
      ),
      [401, 401, 401],
    );
    // Locked out for the window, even with a valid token now.
    assert.deepEqual(
      await statuses(2, () =>
        call(`${base}/v1/admin/identity`, { token: adminUser("user_a") }),
      ),
      [429, 429],
    );
    // The public domain has its own, looser failure budget.
    assert.deepEqual(
      await statuses(1, () => call(`${base}/v1/public/identity`)),
      [401],
    );
  });

  it("does not charge requests that are still in progress", async () => {
    const base = await startApp({
      limits: { adminAuthFailuresPer15Minutes: 3 },
    });
    const at = async (token: string) => {
      const response = await call(`${base}/v1/admin/identity`, { token });
      await response.body?.cancel();
      return response.status;
    };
    const together = (token: string) =>
      Promise.all(Array.from({ length: 12 }, () => at(token)));

    // Far more valid requests at once than the failure limit: all succeed.
    assert.deepEqual(
      await together(adminUser("user_busy")),
      Array.from({ length: 12 }, () => 200),
    );
    // Concurrent failures are still each counted: exactly three get a 401.
    const forged = mintToken(adminInstance, ADMIN, {
      signWith: publicInstance.privateKey,
    });
    const results = await together(forged);
    assert.equal(results.filter((s) => s === 401).length, 3);
    assert.equal(results.filter((s) => s === 429).length, 9);
    assert.equal(await at(adminUser("user_busy")), 429, "still locked out");
  });

  it("does not count successful authentications as failures", async () => {
    const base = await startApp({
      limits: { adminAuthFailuresPer15Minutes: 2 },
    });
    const results = await statuses(10, () =>
      call(`${base}/v1/admin/identity`, { token: adminUser("user_a") }),
    );
    assert.ok(results.every((status) => status === 200));
  });

  it("gives each verified identity its own quota, even from one shared IP", async () => {
    // Models many users reaching the API through one Next.js server.
    const base = await startApp({
      limits: { adminIdentityPerMinute: 2, publicIdentityPerMinute: 3 },
    });
    assert.deepEqual(
      await statuses(3, () =>
        call(`${base}/v1/admin/identity`, { token: adminUser("user_pastor") }),
      ),
      [200, 200, 429],
    );
    assert.deepEqual(
      await statuses(2, () =>
        call(`${base}/v1/admin/identity`, { token: adminUser("user_owner") }),
      ),
      [200, 200],
      "another administrator is unaffected",
    );
    assert.deepEqual(
      await statuses(4, () =>
        call(`${base}/v1/public/identity`, {
          token: publicUser("user_pastor"),
        }),
      ),
      [200, 200, 200, 429],
      "the same subject on the public instance is a different identity",
    );
  });
});

describe("client IP resolution", () => {
  it("ignores X-Forwarded-For by default: spoofed addresses cannot bypass limits", async () => {
    const base = await startApp({ limits: { globalPerMinute: 3 } });
    let n = 0;
    const results = await statuses(5, () => {
      n += 1;
      return call(`${base}/v1/unknown`, {
        headers: {
          "X-Forwarded-For": `198.51.100.${n}`,
          "X-Real-IP": `198.51.100.${n}`,
          Forwarded: `for=198.51.100.${n}`,
        },
      });
    });
    assert.deepEqual(results, [404, 404, 404, 429, 429]);
  });

  it("behind a configured trusted proxy, limits apply per real client and prepended values are ignored", async () => {
    // TRUST_PROXY=loopback: the proxy (here, the test client on 127.0.0.1)
    // appends the real client address as the right-most entry.
    const base = await startApp({
      limits: { globalPerMinute: 2 },
      trustProxy: ["loopback"],
    });
    let n = 0;
    const clientA = await statuses(3, () => {
      n += 1;
      return call(`${base}/v1/unknown`, {
        headers: { "X-Forwarded-For": `10.9.9.${n}, 203.0.113.10` },
      });
    });
    assert.deepEqual(clientA, [404, 404, 429]);
    const clientB = await statuses(1, () =>
      call(`${base}/v1/unknown`, {
        headers: { "X-Forwarded-For": "203.0.113.20" },
      }),
    );
    assert.deepEqual(clientB, [404]);
  });
});

describe("webhook routes", () => {
  it("are not counted by the global limit, so browsing cannot block Clerk deliveries", async () => {
    const base = await startApp({ limits: { globalPerMinute: 2 } });
    await statuses(3, () => call(`${base}/v1/unknown`)); // exhaust global
    const results = await statuses(5, () =>
      fetch(`${base}/v1/webhooks/clerk/public`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      }),
    );
    // Unconfigured endpoints answer 503: rejected, but never rate limited.
    assert.ok(results.every((status) => status === 503));
  });

  it("have their own explicit per-route limit", async () => {
    const base = await startApp({ limits: { webhookPerMinute: 3 } });
    const post = (path: string) =>
      fetch(`${base}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
    assert.deepEqual(
      await statuses(4, () => post("/v1/webhooks/clerk/admin")),
      [503, 503, 503, 429],
    );
    assert.deepEqual(
      await statuses(1, () => post("/v1/webhooks/clerk/public")),
      [503],
      "each endpoint has its own counter",
    );
  });
});

describe("in-memory counters", () => {
  it("are per app instance (not shared): a new process starts from zero", async () => {
    const first = await startApp({ limits: { globalPerMinute: 1 } });
    assert.deepEqual(
      await statuses(2, () => call(`${first}/v1/unknown`)),
      [404, 429],
    );
    const current = server;
    server = undefined;
    await new Promise<void>((resolve) => current?.close(() => resolve()));
    const second = await startApp({ limits: { globalPerMinute: 1 } });
    assert.deepEqual(
      await statuses(1, () => call(`${second}/v1/unknown`)),
      [404],
    );
  });
});
