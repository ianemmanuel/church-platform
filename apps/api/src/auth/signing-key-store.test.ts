/**
 * Signing-key retrieval: caching, refresh-storm protection, unknown-kid
 * cooldown, per-instance isolation and outage behaviour. Exercised end to end
 * through the real verifier and Clerk's verifyToken, against a local stand-in
 * for Clerk's Backend API JWKS endpoint (no real Clerk calls).
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import {
  createFakeClerkInstance,
  mintToken,
  rotateFakeClerkKey,
  startFakeClerkBackendApi,
  type FakeClerkBackendApi,
  type FakeClerkInstance,
} from "../test-support/clerk-fixtures.js";
import {
  createClerkSessionVerifier,
  TokenRejectedError,
  type ClerkSessionVerifier,
} from "./clerk-verifier.js";

const WEB = "http://localhost:3000";
const ADMIN = "http://localhost:3001";
const COOLDOWN_MS = 15_000;

let api: FakeClerkBackendApi;
let clock = 0;
const publicInstance = createFakeClerkInstance("public");
const adminInstance = createFakeClerkInstance("admin");

function verifierFor(
  instance: FakeClerkInstance,
  domain: "public" | "privileged",
): ClerkSessionVerifier {
  return createClerkSessionVerifier({
    domain,
    issuer: instance.issuer,
    secretKey: instance.secretKey,
    authorizedParties: [domain === "public" ? WEB : ADMIN],
    apiUrl: api.url,
    keyStore: { now: () => clock, refreshCooldownMs: COOLDOWN_MS },
  });
}

async function outcome(
  verifier: ClerkSessionVerifier,
  token: string,
): Promise<string> {
  try {
    await verifier.verify(token);
    return "accepted";
  } catch (error) {
    assert.ok(error instanceof TokenRejectedError, String(error));
    return `${error.kind}:${error.reason}`;
  }
}

/** A token signed by the instance's real key but naming a kid Clerk never published. */
function unknownKidToken(instance: FakeClerkInstance, azp: string): string {
  return mintToken(instance, azp, {
    header: { kid: `ins_unknown_${randomBytes(6).toString("hex")}` },
  });
}

before(async () => {
  api = await startFakeClerkBackendApi([publicInstance, adminInstance]);
});
after(async () => {
  await api.close();
});
beforeEach(() => {
  clock = 1_000_000;
  api.setFailing(false);
  api.setDelayMs(0);
});

describe("signing-key cache", () => {
  it("fetches once and reuses cached keys for subsequent tokens", async () => {
    const verifier = verifierFor(publicInstance, "public");
    const before = api.requests(publicInstance.secretKey);
    for (let i = 0; i < 25; i += 1) {
      assert.equal(
        await outcome(verifier, mintToken(publicInstance, WEB)),
        "accepted",
      );
    }
    assert.equal(api.requests(publicInstance.secretKey) - before, 1);
  });

  it("collapses concurrent lookups of the same missing key into one request", async () => {
    const verifier = verifierFor(publicInstance, "public");
    api.setDelayMs(150);
    const before = api.requests(publicInstance.secretKey);
    const results = await Promise.all(
      Array.from({ length: 50 }, () =>
        outcome(verifier, mintToken(publicInstance, WEB)),
      ),
    );
    assert.ok(results.every((result) => result === "accepted"));
    assert.equal(api.requests(publicInstance.secretKey) - before, 1);
  });

  it("bounds refreshes caused by unknown kids to one per cooldown window", async () => {
    const verifier = verifierFor(publicInstance, "public");
    await outcome(verifier, mintToken(publicInstance, WEB)); // warm
    const before = api.requests();

    // 200 attacker tokens with random kids, sequential and concurrent.
    for (let i = 0; i < 100; i += 1) {
      assert.equal(
        await outcome(verifier, unknownKidToken(publicInstance, WEB)),
        "invalid:jwk-kid-mismatch",
      );
    }
    await Promise.all(
      Array.from({ length: 100 }, () =>
        outcome(verifier, unknownKidToken(publicInstance, WEB)),
      ),
    );
    assert.equal(api.requests() - before, 0, "within cooldown after warm-up");

    clock += COOLDOWN_MS;
    for (let i = 0; i < 100; i += 1) {
      await outcome(verifier, unknownKidToken(publicInstance, WEB));
    }
    assert.equal(api.requests() - before, 1, "one refresh per window");
  });

  it("picks up a rotated key once the cooldown allows a refresh", async () => {
    const verifier = verifierFor(adminInstance, "privileged");
    await outcome(verifier, mintToken(adminInstance, ADMIN)); // warm
    const rotated = rotateFakeClerkKey(adminInstance);
    api.publish(rotated);

    clock += COOLDOWN_MS;
    assert.equal(
      await outcome(verifier, mintToken(rotated, ADMIN)),
      "accepted",
    );
    assert.equal(
      await outcome(verifier, mintToken(adminInstance, ADMIN)),
      "accepted",
      "the previous key stays valid while Clerk still publishes it",
    );
  });

  it("keeps public and privileged keys isolated", async () => {
    const publicVerifier = verifierFor(publicInstance, "public");
    const adminBefore = api.requests(adminInstance.secretKey);

    assert.equal(
      await outcome(publicVerifier, mintToken(publicInstance, WEB)),
      "accepted",
    );
    // An admin token's kid is not in the public JWKS, whatever azp it claims.
    assert.equal(
      await outcome(publicVerifier, mintToken(adminInstance, WEB)),
      "invalid:jwk-kid-mismatch",
    );
    assert.equal(
      api.requests(adminInstance.secretKey),
      adminBefore,
      "the public verifier never uses the privileged secret key",
    );

    const adminVerifier = verifierFor(adminInstance, "privileged");
    assert.equal(
      await outcome(adminVerifier, mintToken(publicInstance, ADMIN)),
      "invalid:jwk-kid-mismatch",
    );
  });

  it("rejects malformed kids without contacting Clerk", async () => {
    const verifier = verifierFor(publicInstance, "public");
    const before = api.requests();
    for (const kid of ["", "../../v1/users", "x".repeat(200), 42]) {
      assert.equal(
        await outcome(
          verifier,
          mintToken(publicInstance, WEB, { header: { kid } }),
        ),
        "invalid:token-invalid-kid",
      );
    }
    assert.equal(api.requests() - before, 0);
  });
});

describe("Clerk outages", () => {
  it("reports unavailable (503) on a cold cache and never accepts the token", async () => {
    const verifier = verifierFor(publicInstance, "public");
    api.setFailing(true);
    assert.equal(
      await outcome(verifier, mintToken(publicInstance, WEB)),
      "unavailable:jwk-remote-failed-to-load",
    );
    const forged = mintToken(publicInstance, WEB, {
      signWith: createFakeClerkInstance("forger").privateKey,
    });
    clock += COOLDOWN_MS;
    assert.match(await outcome(verifier, forged), /^unavailable:/);
  });

  it("keeps verifying with recently fetched keys during a short outage, then fails closed", async () => {
    const verifier = verifierFor(publicInstance, "public");
    await outcome(verifier, mintToken(publicInstance, WEB)); // warm
    api.setFailing(true);

    clock += 10 * 60_000; // keys stale (5 min), outage ongoing
    assert.equal(
      await outcome(verifier, mintToken(publicInstance, WEB)),
      "accepted",
    );
    const forged = mintToken(publicInstance, WEB, {
      signWith: createFakeClerkInstance("forger").privateKey,
    });
    assert.equal(
      await outcome(verifier, forged),
      "invalid:token-invalid-signature",
      "stale keys still verify signatures",
    );
    assert.match(
      await outcome(verifier, unknownKidToken(publicInstance, WEB)),
      /^unavailable:/,
      "an unknown kid during an outage is not called invalid",
    );

    clock += 60 * 60_000; // beyond the 1 h stale limit
    assert.equal(
      await outcome(verifier, mintToken(publicInstance, WEB)),
      "unavailable:jwk-remote-failed-to-load",
    );
  });

  it("treats a rejected secret key as unavailable, not as a bad token", async () => {
    const verifier = createClerkSessionVerifier({
      domain: "public",
      issuer: publicInstance.issuer,
      secretKey: "sk_test_not_known_to_this_backend",
      authorizedParties: [WEB],
      apiUrl: api.url,
    });
    assert.equal(
      await outcome(verifier, mintToken(publicInstance, WEB)),
      "unavailable:secret-key-invalid",
    );
  });

  it("times out a hanging Clerk response", async () => {
    const verifier = createClerkSessionVerifier({
      domain: "public",
      issuer: publicInstance.issuer,
      secretKey: publicInstance.secretKey,
      authorizedParties: [WEB],
      apiUrl: api.url,
      keyStore: { fetchTimeoutMs: 200 },
    });
    api.setDelayMs(2_000);
    const started = Date.now();
    assert.match(
      await outcome(verifier, mintToken(publicInstance, WEB)),
      /^unavailable:/,
    );
    assert.ok(Date.now() - started < 1_500);
  });
});

describe("3072-bit signing keys (Clerk default for new applications)", () => {
  const large = createFakeClerkInstance("large", { modulusLength: 3072 });

  it("verifies via JWKS and via a pinned PEM key", async () => {
    api.publish(large);
    assert.equal(
      await outcome(verifierFor(large, "public"), mintToken(large, WEB)),
      "accepted",
    );
    const pinned = createClerkSessionVerifier({
      domain: "public",
      issuer: large.issuer,
      jwtKey: large.jwtKey,
      authorizedParties: [WEB],
    });
    assert.equal(await outcome(pinned, mintToken(large, WEB)), "accepted");
  });
});
