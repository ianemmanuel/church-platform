/**
 * Identity synchronisation end to end: signed deliveries → real Express app →
 * Clerk's real verifyWebhook → REAL local PostgreSQL (docker compose).
 * Locally signed; not deliveries from Clerk. Skipped without DATABASE_URL.
 * Uses per-run issuers and random subjects, and removes its own rows.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Writable } from "node:stream";
import { after, before, describe, it } from "node:test";
import { createDatabaseClient, type DatabaseClient } from "@repo/db";
import { createApp } from "../app.js";
import { createClerkSessionVerifier } from "../auth/clerk-verifier.js";
import { createLogger } from "../infrastructure/logger.js";
import { generousRateLimits } from "../test-support/app-fixtures.js";
import { createFakeClerkInstance } from "../test-support/clerk-fixtures.js";
import {
  createWebhookSecret,
  deletedEvent,
  newSubject,
  postDelivery,
  signDelivery,
  userEvent,
  type SignedDelivery,
} from "../test-support/webhook-fixtures.js";
import { createClerkIdentitySync } from "./clerk-identity-sync.js";

const databaseUrl = process.env["DATABASE_URL"];
const skip =
  databaseUrl === undefined || databaseUrl === ""
    ? "DATABASE_URL not set (needs apps/api/.env and Postgres up)"
    : false;

const run = randomBytes(4).toString("hex");
const PUBLIC_ISSUER = `https://public-${run}.clerk.test.invalid`;
const ADMIN_ISSUER = `https://admin-${run}.clerk.test.invalid`;
const publicSecret = createWebhookSecret();
const adminSecret = createWebhookSecret();
const subjects: string[] = [];
const subject = () => {
  const value = newSubject();
  subjects.push(value);
  return value;
};

let db: DatabaseClient;
const servers: Server[] = [];

async function startApp(database: DatabaseClient): Promise<string> {
  const key = createFakeClerkInstance("unused");
  const app = createApp({
    logger: createLogger(
      { NODE_ENV: "test", LOG_LEVEL: "silent" },
      new Writable({ write: (_c, _e, cb) => cb() }),
    ),
    db: database,
    corsAllowedOrigins: [],
    trustProxy: false,
    rateLimits: generousRateLimits,
    identitySync: createClerkIdentitySync(database),
    webhooks: {
      public: { issuer: PUBLIC_ISSUER, signingSecret: publicSecret },
      privileged: { issuer: ADMIN_ISSUER, signingSecret: adminSecret },
    },
    publicVerifier: createClerkSessionVerifier({
      domain: "public",
      issuer: PUBLIC_ISSUER,
      jwtKey: key.jwtKey,
      authorizedParties: ["http://localhost:3000"],
    }),
    privilegedVerifier: createClerkSessionVerifier({
      domain: "privileged",
      issuer: ADMIN_ISSUER,
      jwtKey: key.jwtKey,
      authorizedParties: ["http://localhost:3001"],
    }),
  });
  return new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => {
      servers.push(s);
      resolve(`http://127.0.0.1:${(s.address() as AddressInfo).port}`);
    });
  });
}

let base: string;
const publicUrl = () => `${base}/v1/webhooks/clerk/public`;
const adminUrl = () => `${base}/v1/webhooks/clerk/admin`;

async function send(
  url: string,
  delivery: SignedDelivery,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await postDelivery(url, delivery);
  return {
    status: response.status,
    body: (await response.json()) as Record<string, unknown>,
  };
}
const toPublic = (payload: unknown, svixId?: string) =>
  send(
    publicUrl(),
    signDelivery(publicSecret, payload, svixId === undefined ? {} : { svixId }),
  );
const toAdmin = (payload: unknown) =>
  send(adminUrl(), signDelivery(adminSecret, payload));

const identity = (issuer: string, sub: string) =>
  db.externalIdentity.findUnique({
    where: { issuer_subject: { issuer, subject: sub } },
  });
const eventRows = (sub: string) =>
  db.clerkWebhookEvent.count({ where: { subject: sub } });

describe("Clerk identity synchronisation (real PostgreSQL)", { skip }, () => {
  before(async () => {
    db = createDatabaseClient({ connectionString: databaseUrl ?? "" });
    base = await startApp(db);
  });

  after(async () => {
    await Promise.all(
      servers.map(
        (s) => new Promise<void>((resolve) => s.close(() => resolve())),
      ),
    );
    const ours = { issuer: { in: [PUBLIC_ISSUER, ADMIN_ISSUER] } };
    const userIds = (
      await db.externalIdentity.findMany({
        where: ours,
        select: { userId: true },
      })
    ).map((row) => row.userId);
    await db.externalIdentity.deleteMany({ where: ours });
    await db.user.deleteMany({ where: { id: { in: userIds } } });
    await db.clerkWebhookEvent.deleteMany({
      where: { subject: { in: subjects } },
    });
    await db.$disconnect();
  });

  it("public user.created creates a PUBLIC identity keyed by (issuer, subject)", async () => {
    const sub = subject();
    const result = await toPublic(
      userEvent("user.created", {
        id: sub,
        email: "member@example.com",
        firstName: "Ruth",
      }),
    );
    assert.equal(result.status, 200);
    assert.deepEqual(result.body, { status: "processed", outcome: "APPLIED" });
    const row = await identity(PUBLIC_ISSUER, sub);
    assert.equal(row?.domain, "PUBLIC");
    assert.equal(row?.primaryEmail, "member@example.com");
    assert.equal(row?.firstName, "Ruth");
    assert.equal(row?.status, "ACTIVE");
    assert.equal(row?.banned, false);
    assert.equal(row?.deletedAt, null);
    assert.equal(await eventRows(sub), 1);
  });

  it("admin user.created creates a separate ADMIN identity; same email never merges", async () => {
    const email = "pastor@example.com";
    const publicSub = subject();
    const adminSub = subject();
    await toPublic(userEvent("user.created", { id: publicSub, email }));
    assert.equal(
      (await toAdmin(userEvent("user.created", { id: adminSub, email })))
        .status,
      200,
    );

    const rows = await db.externalIdentity.findMany({
      where: {
        primaryEmail: email,
        issuer: { in: [PUBLIC_ISSUER, ADMIN_ISSUER] },
      },
      orderBy: { domain: "asc" },
    });
    assert.deepEqual(
      rows.map((r) => [r.domain, r.issuer, r.subject]),
      [
        ["PUBLIC", PUBLIC_ISSUER, publicSub],
        ["ADMIN", ADMIN_ISSUER, adminSub],
      ],
    );
  });

  it("the same subject string in both applications stays two identities", async () => {
    const sub = subject();
    await toPublic(userEvent("user.created", { id: sub, firstName: "Public" }));
    await toAdmin(userEvent("user.created", { id: sub, firstName: "Admin" }));
    await toAdmin(deletedEvent(sub));
    assert.equal((await identity(PUBLIC_ISSUER, sub))?.status, "ACTIVE");
    assert.equal((await identity(PUBLIC_ISSUER, sub))?.firstName, "Public");
    assert.equal((await identity(ADMIN_ISSUER, sub))?.status, "DELETED");
  });

  it("user.updated synchronises profile changes", async () => {
    const sub = subject();
    const t0 = Date.now() - 10_000;
    await toPublic(
      userEvent(
        "user.created",
        { id: sub, firstName: "Naomi", createdAt: t0 },
        t0,
      ),
    );
    const result = await toPublic(
      userEvent(
        "user.updated",
        {
          id: sub,
          firstName: "Mara",
          email: "mara@example.com",
          createdAt: t0,
          updatedAt: t0 + 5_000,
        },
        t0 + 5_000,
      ),
    );
    assert.equal(result.body["outcome"], "APPLIED");
    const row = await identity(PUBLIC_ISSUER, sub);
    assert.equal(row?.firstName, "Mara");
    assert.equal(row?.primaryEmail, "mara@example.com");
    assert.equal(row?.providerUpdatedAt?.getTime(), t0 + 5_000);
  });

  it("banned and unbanned states synchronise from user.updated (not a deletion)", async () => {
    const sub = subject();
    const t0 = Date.now() - 20_000;
    await toAdmin(userEvent("user.created", { id: sub, createdAt: t0 }, t0));
    await toAdmin(
      userEvent(
        "user.updated",
        { id: sub, banned: true, createdAt: t0, updatedAt: t0 + 1_000 },
        t0 + 1_000,
      ),
    );
    let row = await identity(ADMIN_ISSUER, sub);
    assert.equal(row?.banned, true);
    assert.equal(row?.status, "BANNED");
    assert.equal(row?.deletedAt, null);

    // Even if Clerk did not bump updated_at, the later event still applies.
    await toAdmin(
      userEvent(
        "user.updated",
        { id: sub, banned: false, createdAt: t0, updatedAt: t0 + 1_000 },
        t0 + 2_000,
      ),
    );
    row = await identity(ADMIN_ISSUER, sub);
    assert.equal(row?.banned, false);
    assert.equal(row?.status, "ACTIVE");
  });

  it("user.deleted keeps a tombstone: DELETED, deletion time, personal data cleared", async () => {
    const sub = subject();
    const t0 = Date.now() - 30_000;
    await toPublic(
      userEvent(
        "user.created",
        { id: sub, email: "gone@example.com", createdAt: t0 },
        t0,
      ),
    );
    const deletedAt = t0 + 3_000;
    assert.equal(
      (await toPublic(deletedEvent(sub, deletedAt))).body["outcome"],
      "APPLIED",
    );
    const row = await identity(PUBLIC_ISSUER, sub);
    assert.ok(row !== null, "row is retained");
    assert.equal(row.status, "DELETED");
    assert.equal(row.deletedAt?.getTime(), deletedAt);
    assert.equal(row.primaryEmail, null);
    assert.equal(row.firstName, null);
  });

  it("duplicate delivery (same svix-id) is acknowledged and never re-applied", async () => {
    const sub = subject();
    const t0 = Date.now() - 40_000;
    const first = signDelivery(
      publicSecret,
      userEvent(
        "user.created",
        { id: sub, firstName: "First", createdAt: t0 },
        t0,
      ),
    );
    assert.equal((await send(publicUrl(), first)).body["status"], "processed");
    await toPublic(
      userEvent(
        "user.updated",
        { id: sub, firstName: "Second", createdAt: t0, updatedAt: t0 + 1_000 },
        t0 + 1_000,
      ),
    );

    const again = await send(publicUrl(), first); // Clerk retry of the first event
    assert.equal(again.status, 200);
    assert.deepEqual(again.body, { status: "duplicate" });
    assert.equal((await identity(PUBLIC_ISSUER, sub))?.firstName, "Second");
    assert.equal(await eventRows(sub), 2);
    assert.equal(
      await db.externalIdentity.count({ where: { subject: sub } }),
      1,
    );
  });

  it("concurrent duplicate deliveries apply exactly once", async () => {
    const sub = subject();
    const delivery = signDelivery(
      publicSecret,
      userEvent("user.created", { id: sub }),
    );
    const results = await Promise.all(
      Array.from({ length: 12 }, () => send(publicUrl(), delivery)),
    );
    assert.ok(results.every((r) => r.status === 200));
    assert.equal(
      results.filter((r) => r.body["status"] === "processed").length,
      1,
    );
    assert.equal(
      results.filter((r) => r.body["status"] === "duplicate").length,
      11,
    );
    assert.equal(await eventRows(sub), 1);
    assert.equal(
      await db.externalIdentity.count({ where: { subject: sub } }),
      1,
    );
  });

  it("out-of-order updates: an older snapshot never overwrites a newer one", async () => {
    const sub = subject();
    const t0 = Date.now() - 50_000;
    // Newer update arrives first, then the create and an older update.
    await toPublic(
      userEvent(
        "user.updated",
        { id: sub, firstName: "Newest", createdAt: t0, updatedAt: t0 + 9_000 },
        t0 + 9_000,
      ),
    );
    const older = await toPublic(
      userEvent(
        "user.updated",
        { id: sub, firstName: "Older", createdAt: t0, updatedAt: t0 + 4_000 },
        t0 + 4_000,
      ),
    );
    const create = await toPublic(
      userEvent(
        "user.created",
        { id: sub, firstName: "Original", createdAt: t0 },
        t0,
      ),
    );
    assert.equal(older.body["outcome"], "IGNORED_STALE");
    assert.equal(create.body["outcome"], "IGNORED_STALE");
    assert.equal((await identity(PUBLIC_ISSUER, sub))?.firstName, "Newest");
  });

  it("late create/update after deletion never resurrects the identity", async () => {
    const sub = subject();
    const t0 = Date.now() - 60_000;
    // Deletion arrives before anything else: a tombstone is created.
    assert.equal(
      (await toAdmin(deletedEvent(sub, t0 + 10_000))).body["outcome"],
      "APPLIED",
    );
    const lateCreate = await toAdmin(
      userEvent("user.created", { id: sub, createdAt: t0 }, t0),
    );
    const lateUpdate = await toAdmin(
      userEvent(
        "user.updated",
        { id: sub, createdAt: t0, updatedAt: t0 + 20_000 },
        t0 + 20_000,
      ),
    );
    const repeatDelete = await toAdmin(deletedEvent(sub, t0 + 30_000));
    for (const result of [lateCreate, lateUpdate, repeatDelete]) {
      assert.equal(result.body["outcome"], "IGNORED_DELETED");
    }
    const row = await identity(ADMIN_ISSUER, sub);
    assert.equal(row?.status, "DELETED");
    assert.equal(row?.deletedAt?.getTime(), t0 + 10_000);
    assert.equal(row?.primaryEmail, null);
  });

  it("an invalid signature never modifies the database", async () => {
    const sub = subject();
    await toPublic(userEvent("user.created", { id: sub }));
    const forged = signDelivery(createWebhookSecret(), deletedEvent(sub));
    assert.equal((await send(publicUrl(), forged)).status, 400);
    const crossed = signDelivery(adminSecret, deletedEvent(sub));
    assert.equal((await send(publicUrl(), crossed)).status, 400);
    assert.equal((await identity(PUBLIC_ISSUER, sub))?.status, "ACTIVE");
    assert.equal(await eventRows(sub), 1);
  });

  it("a failure mid-transaction rolls back everything; Clerk's retry then succeeds", async () => {
    let armed = true;
    const bind = (target: object, prop: string | symbol) => {
      const value: unknown = Reflect.get(target, prop);
      return typeof value === "function"
        ? (value as (...a: unknown[]) => unknown).bind(target)
        : value;
    };
    // Fails the ledger insert AFTER the identity write, once.
    const flaky = new Proxy(db, {
      get(target, prop) {
        if (prop !== "$transaction") return bind(target, prop);
        return (fn: (tx: unknown) => Promise<unknown>) =>
          target.$transaction((tx) =>
            fn(
              new Proxy(tx, {
                get(t, p) {
                  if (p !== "clerkWebhookEvent" || !armed) return bind(t, p);
                  return new Proxy(t.clerkWebhookEvent, {
                    get(d, q) {
                      if (q !== "create") return bind(d, q);
                      return () => {
                        armed = false;
                        return Promise.reject(new Error("simulated failure"));
                      };
                    },
                  });
                },
              }),
            ),
          );
      },
    });
    const flakyBase = await startApp(flaky);
    const sub = subject();
    const delivery = signDelivery(
      publicSecret,
      userEvent("user.created", { id: sub }),
    );

    const firstTry = await send(
      `${flakyBase}/v1/webhooks/clerk/public`,
      delivery,
    );
    assert.equal(firstTry.status, 503);
    assert.equal(
      await identity(PUBLIC_ISSUER, sub),
      null,
      "identity write rolled back",
    );
    assert.equal(await eventRows(sub), 0, "not marked processed");

    const retry = await send(`${flakyBase}/v1/webhooks/clerk/public`, delivery);
    assert.equal(retry.status, 200);
    assert.equal(retry.body["status"], "processed");
    assert.equal((await identity(PUBLIC_ISSUER, sub))?.status, "ACTIVE");
  });

  it("database unavailable: retryable 503, nothing acknowledged", async () => {
    const down = createDatabaseClient({
      connectionString: "postgresql://nobody:nothing@127.0.0.1:1/none",
    });
    const downBase = await startApp(down);
    const result = await send(
      `${downBase}/v1/webhooks/clerk/public`,
      signDelivery(publicSecret, userEvent("user.created", { id: subject() })),
    );
    assert.equal(result.status, 503);
    assert.equal(
      (result.body["error"] as { code: string }).code,
      "WEBHOOK_PROCESSING_FAILED",
    );
    await down.$disconnect();
  });
});
