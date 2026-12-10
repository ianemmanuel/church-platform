/**
 * PostgresRateLimitStore against the REAL local PostgreSQL (docker compose).
 * Skipped when DATABASE_URL is not set. Uses unique prefixes and removes its
 * own rows.
 */
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Writable } from "node:stream";
import { after, before, describe, it } from "node:test";
import { createDatabaseClient, type DatabaseClient } from "@repo/db";
import type { Options } from "express-rate-limit";
import { createApp } from "../../app.js";
import { createClerkSessionVerifier } from "../../auth/clerk-verifier.js";
import { createLogger } from "../../infrastructure/logger.js";
import { generousRateLimits } from "../../test-support/app-fixtures.js";
import {
  createFakeClerkInstance,
  mintToken,
} from "../../test-support/clerk-fixtures.js";
import {
  deleteExpiredRateLimitBuckets,
  PostgresRateLimitStore,
} from "./postgres-store.js";

const databaseUrl = process.env["DATABASE_URL"];
const skip =
  databaseUrl === undefined || databaseUrl === ""
    ? "DATABASE_URL not set (run with apps/api/.env and Postgres up)"
    : false;

const run = randomBytes(4).toString("hex");
const usedPrefixes: string[] = [];
let db: DatabaseClient;

function store(name: string, windowMs = 60_000): PostgresRateLimitStore {
  const prefix = `test-${run}-${name}`;
  if (!usedPrefixes.includes(prefix)) usedPrefixes.push(prefix);
  // Generous timeout: CI machines may be busy; the 1 s production default is
  // covered by the GuardedStore failure-policy tests.
  const s = new PostgresRateLimitStore(db, prefix, 10_000);
  s.init({ windowMs } as Options);
  return s;
}

const hashOf = (prefix: string, key: string) =>
  createHash("sha256").update(`${prefix}:${key}`).digest("hex");

describe("PostgresRateLimitStore (real PostgreSQL)", { skip }, () => {
  before(() => {
    db = createDatabaseClient({ connectionString: databaseUrl ?? "" });
  });

  after(async () => {
    for (const prefix of usedPrefixes) {
      for (const key of [
        "203.0.113.7",
        "concurrent",
        "short",
        "temp",
        "127.0.0.1",
      ]) {
        await db.$executeRaw`DELETE FROM rate_limit_buckets WHERE key = ${hashOf(prefix, key)}`;
      }
    }
    await db.$disconnect();
  });

  it("shares counters between store instances (as between API instances)", async () => {
    const instanceA = store("shared");
    const instanceB = store("shared");
    const hits: number[] = [];
    for (const s of [instanceA, instanceB, instanceA, instanceB]) {
      hits.push((await s.increment("203.0.113.7")).totalHits);
    }
    assert.deepEqual(hits, [1, 2, 3, 4]);
  });

  it("increments atomically under concurrency", async () => {
    const s = store("atomic");
    const results = await Promise.all(
      Array.from({ length: 40 }, () => s.increment("concurrent")),
    );
    const sorted = results.map((r) => r.totalHits).sort((a, b) => a - b);
    assert.deepEqual(
      sorted,
      Array.from({ length: 40 }, (_, i) => i + 1),
    );
  });

  it("starts a new window after reset time, and supports decrement/reset", async () => {
    const s = store("window", 2_000);
    await s.increment("short");
    await s.increment("short");
    await s.decrement("short");
    assert.equal((await s.increment("short")).totalHits, 2);
    await new Promise((resolve) => setTimeout(resolve, 2_200));
    assert.equal((await s.increment("short")).totalHits, 1);
    await s.resetKey("short");
    assert.equal((await s.increment("short")).totalHits, 1);
  });

  it("stores only hashed keys, never the client address", async () => {
    const s = store("hashed");
    await s.increment("203.0.113.7");
    const rows = await db.$queryRaw<{ key: string }[]>`
      SELECT key FROM rate_limit_buckets WHERE key LIKE ${"%203.0.113.7%"}`;
    assert.equal(rows.length, 0);
    const own = await db.$queryRaw<{ key: string }[]>`
      SELECT key FROM rate_limit_buckets WHERE key = ${hashOf(`test-${run}-hashed`, "203.0.113.7")}`;
    assert.equal(own.length, 1);
  });

  it("cleans up expired buckets", async () => {
    const s = store("expiry", 50);
    await s.increment("temp");
    await new Promise((resolve) => setTimeout(resolve, 120));
    await deleteExpiredRateLimitBuckets(db);
    const rows = await db.$queryRaw<{ key: string }[]>`
      SELECT key FROM rate_limit_buckets WHERE key = ${hashOf(`test-${run}-expiry`, "temp")}`;
    assert.equal(rows.length, 0);
  });

  it("enforces one limit across two running API instances", async () => {
    const admin = createFakeClerkInstance("admin");
    const silent = new Writable({ write: (_c, _e, cb) => cb() });
    const prefix = `test-${run}-app`;
    const servers: Server[] = [];
    const urls: string[] = [];
    for (let i = 0; i < 2; i += 1) {
      const app = createApp({
        logger: createLogger({ NODE_ENV: "test", LOG_LEVEL: "silent" }, silent),
        db,
        corsAllowedOrigins: [],
        trustProxy: false,
        rateLimits: { ...generousRateLimits, adminPerMinute: 3 },
        rateLimitStore: (name) => {
          const p = `${prefix}-${name}`;
          if (!usedPrefixes.includes(p)) usedPrefixes.push(p);
          return new PostgresRateLimitStore(db, p, 10_000);
        },
        publicVerifier: createClerkSessionVerifier({
          domain: "public",
          issuer: "https://unused.clerk.test.invalid",
          jwtKey: admin.jwtKey,
          authorizedParties: ["http://localhost:3000"],
        }),
        privilegedVerifier: createClerkSessionVerifier({
          domain: "privileged",
          issuer: admin.issuer,
          jwtKey: admin.jwtKey,
          authorizedParties: ["http://localhost:3001"],
        }),
      });
      await new Promise<void>((resolve) => {
        const s = app.listen(0, "127.0.0.1", () => {
          servers.push(s);
          urls.push(`http://127.0.0.1:${(s.address() as AddressInfo).port}`);
          resolve();
        });
      });
    }
    try {
      const token = mintToken(admin, "http://localhost:3001");
      const results: number[] = [];
      for (const url of [urls[0], urls[1], urls[0], urls[1]]) {
        const response = await fetch(`${url}/v1/admin/identity`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        results.push(response.status);
      }
      assert.deepEqual(results, [200, 200, 200, 429]);
    } finally {
      await Promise.all(
        servers.map(
          (s) => new Promise<void>((resolve) => s.close(() => resolve())),
        ),
      );
    }
  });
});
