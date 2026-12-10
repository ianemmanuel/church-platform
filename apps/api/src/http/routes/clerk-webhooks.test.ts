/**
 * Webhook verification through the real Express app and Clerk's real
 * verifyWebhook, with locally generated signing secrets (no deliveries from
 * Clerk). The identity sync is a recorder: these tests prove what reaches it.
 */
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Writable } from "node:stream";
import { after, before, beforeEach, describe, it } from "node:test";
import type { DatabaseClient } from "@repo/db";
import type { ApiErrorResponse } from "@repo/types";
import { createApp } from "../../app.js";
import { createClerkSessionVerifier } from "../../auth/clerk-verifier.js";
import type {
  ClerkIdentitySync,
  ClerkWebhookDelivery,
} from "../../identity-sync/clerk-identity-sync.js";
import { createLogger } from "../../infrastructure/logger.js";
import { generousRateLimits } from "../../test-support/app-fixtures.js";
import { createFakeClerkInstance } from "../../test-support/clerk-fixtures.js";
import {
  clerkEvent,
  createWebhookSecret,
  deletedEvent,
  newSubject,
  postDelivery,
  signDelivery,
  userEvent,
} from "../../test-support/webhook-fixtures.js";

const PUBLIC_ISSUER = "https://public.clerk.test.invalid";
const ADMIN_ISSUER = "https://admin.clerk.test.invalid";
const publicSecret = createWebhookSecret();
const adminSecret = createWebhookSecret();

const received: ClerkWebhookDelivery[] = [];
let failSync = false;
const recordingSync: ClerkIdentitySync = {
  process(delivery) {
    if (failSync) return Promise.reject(new Error("database unavailable"));
    received.push(delivery);
    return Promise.resolve({ status: "processed", outcome: "APPLIED" });
  },
};

const logLines: string[] = [];
const logSink = new Writable({
  write(chunk: Buffer, _encoding, callback) {
    logLines.push(chunk.toString("utf8"));
    callback();
  },
});

let server: Server;
let base: string;
let unconfiguredServer: Server;
let unconfiguredBase: string;

async function start(secrets: {
  public: string | undefined;
  admin: string | undefined;
}): Promise<[Server, string]> {
  const key = createFakeClerkInstance("unused");
  const app = createApp({
    logger: createLogger({ NODE_ENV: "test", LOG_LEVEL: "debug" }, logSink),
    db: {} as DatabaseClient,
    corsAllowedOrigins: [],
    trustProxy: false,
    rateLimits: generousRateLimits,
    identitySync: recordingSync,
    webhooks: {
      public: { issuer: PUBLIC_ISSUER, signingSecret: secrets.public },
      privileged: { issuer: ADMIN_ISSUER, signingSecret: secrets.admin },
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
      resolve([s, `http://127.0.0.1:${(s.address() as AddressInfo).port}`]);
    });
  });
}

before(async () => {
  [server, base] = await start({ public: publicSecret, admin: adminSecret });
  [unconfiguredServer, unconfiguredBase] = await start({
    public: undefined,
    admin: undefined,
  });
});
after(async () => {
  await Promise.all(
    [server, unconfiguredServer].map(
      (s) => new Promise<void>((resolve) => s.close(() => resolve())),
    ),
  );
});
beforeEach(() => {
  received.length = 0;
  failSync = false;
});

const PUBLIC_PATH = "/v1/webhooks/clerk/public";
const ADMIN_PATH = "/v1/webhooks/clerk/admin";

async function errorCode(response: Response): Promise<string> {
  return ((await response.json()) as ApiErrorResponse).error.code;
}

describe("valid deliveries", () => {
  it("public endpoint: verified with the public secret; route fixes domain and issuer", async () => {
    const subject = newSubject();
    const delivery = signDelivery(
      publicSecret,
      userEvent("user.created", { id: subject }),
    );
    const response = await postDelivery(`${base}${PUBLIC_PATH}`, delivery);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      status: "processed",
      outcome: "APPLIED",
    });
    assert.equal(received.length, 1);
    assert.equal(received[0]?.domain, "public");
    assert.equal(received[0]?.issuer, PUBLIC_ISSUER);
    assert.equal(received[0]?.svixId, delivery.svixId);
    assert.equal(received[0]?.event.subject, subject);
  });

  it("admin endpoint: verified with the admin secret", async () => {
    const response = await postDelivery(
      `${base}${ADMIN_PATH}`,
      signDelivery(
        adminSecret,
        userEvent("user.updated", { id: newSubject(), banned: true }),
      ),
    );
    assert.equal(response.status, 200);
    assert.equal(received[0]?.domain, "privileged");
    assert.equal(received[0]?.issuer, ADMIN_ISSUER);
    const event = received[0]?.event;
    assert.ok(event?.type === "user.updated" && event.user.banned);
  });

  it("parses user.deleted (which carries only id and deleted)", async () => {
    const subject = newSubject();
    const response = await postDelivery(
      `${base}${PUBLIC_PATH}`,
      signDelivery(publicSecret, deletedEvent(subject)),
    );
    assert.equal(response.status, 200);
    assert.deepEqual(
      { type: received[0]?.event.type, subject: received[0]?.event.subject },
      { type: "user.deleted", subject },
    );
  });

  it("acknowledges unsupported event types without processing them", async () => {
    for (const type of [
      "session.created",
      "user.merged",
      "organization.created",
    ]) {
      const response = await postDelivery(
        `${base}${PUBLIC_PATH}`,
        signDelivery(publicSecret, clerkEvent(type, { id: "x" })),
      );
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { status: "ignored" });
    }
    assert.equal(received.length, 0);
  });
});

describe("rejected deliveries never reach the database layer", () => {
  const payload = () => userEvent("user.created", { id: newSubject() });

  it("public-signed delivery on the admin endpoint, and the reverse", async () => {
    const onAdmin = await postDelivery(
      `${base}${ADMIN_PATH}`,
      signDelivery(publicSecret, payload()),
    );
    assert.equal(onAdmin.status, 400);
    assert.equal(await errorCode(onAdmin), "INVALID_WEBHOOK_SIGNATURE");
    const onPublic = await postDelivery(
      `${base}${PUBLIC_PATH}`,
      signDelivery(adminSecret, payload()),
    );
    assert.equal(onPublic.status, 400);
    assert.equal(received.length, 0);
  });

  it("missing signature headers", async () => {
    const delivery = signDelivery(publicSecret, payload());
    for (const name of ["svix-signature", "svix-id", "svix-timestamp"]) {
      const response = await postDelivery(`${base}${PUBLIC_PATH}`, delivery, {
        [name]: undefined,
      });
      assert.equal(response.status, 400, name);
    }
    assert.equal(received.length, 0);
  });

  it("invalid signature, tampered body, and a stale timestamp (replay)", async () => {
    const delivery = signDelivery(publicSecret, payload());
    const forged = await postDelivery(`${base}${PUBLIC_PATH}`, delivery, {
      "svix-signature": "v1,AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
    });
    assert.equal(forged.status, 400);

    const tampered = {
      ...delivery,
      body: delivery.body.replace('"banned":false', '"banned":true'),
    };
    assert.notEqual(tampered.body, delivery.body);
    assert.equal(
      (await postDelivery(`${base}${PUBLIC_PATH}`, tampered)).status,
      400,
    );

    const old = signDelivery(publicSecret, payload(), {
      sentAt: new Date(Date.now() - 10 * 60_000),
    });
    assert.equal(
      (await postDelivery(`${base}${PUBLIC_PATH}`, old)).status,
      400,
    );
    assert.equal(received.length, 0);
  });

  it("missing signing secret: fails closed with 503, even for a validly signed delivery", async () => {
    const response = await postDelivery(
      `${unconfiguredBase}${ADMIN_PATH}`,
      signDelivery(adminSecret, payload()),
    );
    assert.equal(response.status, 503);
    assert.equal(await errorCode(response), "WEBHOOK_NOT_CONFIGURED");
    assert.equal(received.length, 0);
  });

  it("verified but malformed payloads", async () => {
    const bad = [
      clerkEvent("user.created", { id: newSubject() }), // no banned/timestamps
      clerkEvent("user.deleted", { object: "user", deleted: true }), // no id
      { type: "user.created", data: {} }, // no timestamp
      "not json at all",
    ];
    for (const body of bad) {
      const response = await postDelivery(
        `${base}${PUBLIC_PATH}`,
        signDelivery(publicSecret, body),
      );
      assert.equal(response.status, 400);
    }
    assert.equal(received.length, 0);
  });

  it("oversized payload (413) and non-JSON content type (400)", async () => {
    const huge = userEvent("user.created", {
      id: newSubject(),
      firstName: "x".repeat(300_000),
    });
    const tooLarge = await postDelivery(
      `${base}${PUBLIC_PATH}`,
      signDelivery(publicSecret, huge),
    );
    assert.equal(tooLarge.status, 413);
    assert.equal(await errorCode(tooLarge), "PAYLOAD_TOO_LARGE");

    const textPlain = await postDelivery(
      `${base}${PUBLIC_PATH}`,
      signDelivery(publicSecret, payload()),
      {
        "content-type": "text/plain",
      },
    );
    assert.equal(textPlain.status, 400);
    assert.equal(received.length, 0);
  });

  it("does not need (or accept as a substitute) a session token", async () => {
    const response = await fetch(`${base}${PUBLIC_PATH}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer a.b.c",
      },
      body: JSON.stringify(payload()),
    });
    assert.equal(response.status, 400);
  });
});

describe("processing failures", () => {
  it("return a retryable 503 so Clerk redelivers", async () => {
    failSync = true;
    const response = await postDelivery(
      `${base}${PUBLIC_PATH}`,
      signDelivery(
        publicSecret,
        userEvent("user.created", { id: newSubject() }),
      ),
    );
    assert.equal(response.status, 503);
    assert.equal(await errorCode(response), "WEBHOOK_PROCESSING_FAILED");
  });

  it("logs never contain signing secrets, signatures or personal data", async () => {
    const email = "very.private.person@example.com";
    const delivery = signDelivery(
      publicSecret,
      userEvent("user.created", {
        id: newSubject(),
        email,
        firstName: "Privatename",
      }),
    );
    await postDelivery(`${base}${PUBLIC_PATH}`, delivery);
    await postDelivery(`${base}${ADMIN_PATH}`, delivery);
    const logs = logLines.join("");
    const signature = delivery.headers["svix-signature"] ?? "";
    assert.ok(signature.length > 10);
    for (const secret of [
      publicSecret,
      adminSecret,
      signature,
      email,
      "Privatename",
    ]) {
      assert.ok(!logs.includes(secret), "sensitive value found in logs");
    }
  });
});
