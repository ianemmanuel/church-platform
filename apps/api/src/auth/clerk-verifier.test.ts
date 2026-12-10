import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
  CLERK_TOKEN_CATEGORY,
  createFakeClerkInstance,
  mintToken,
  startFakeClerkBackendApi,
} from "../test-support/clerk-fixtures.js";
import {
  createClerkSessionVerifier,
  TokenRejectedError,
  type ClerkSessionVerifier,
} from "./clerk-verifier.js";

const WEB = "http://localhost:3000";
const ADMIN = "http://localhost:3001";

const publicInstance = createFakeClerkInstance("public");
const adminInstance = createFakeClerkInstance("admin");

async function rejection(
  verifier: ClerkSessionVerifier,
  token: string,
): Promise<TokenRejectedError> {
  try {
    await verifier.verify(token);
  } catch (error) {
    assert.ok(error instanceof TokenRejectedError, String(error));
    return error;
  }
  assert.fail("expected the token to be rejected");
}

describe("Clerk session verifier: networkless (jwtKey) mode", () => {
  const publicVerifier = createClerkSessionVerifier({
    domain: "public",
    issuer: publicInstance.issuer,
    jwtKey: publicInstance.jwtKey,
    authorizedParties: [WEB],
  });
  const privilegedVerifier = createClerkSessionVerifier({
    domain: "privileged",
    issuer: adminInstance.issuer,
    jwtKey: adminInstance.jwtKey,
    authorizedParties: [ADMIN],
  });

  it("accepts a valid token and returns only verified identity facts", async () => {
    const token = mintToken(publicInstance, WEB, {
      claims: { sub: "user_abc", sid: "sess_xyz" },
    });
    const identity = await publicVerifier.verify(token);
    assert.equal(identity.domain, "public");
    assert.equal(identity.provider, "clerk");
    assert.equal(identity.issuer, publicInstance.issuer);
    assert.equal(identity.subject, "user_abc");
    assert.equal(identity.sessionId, "sess_xyz");
    assert.equal(identity.authorizedParty, WEB);
    assert.deepEqual(identity.factorVerificationAge, {
      firstFactorMinutes: 3,
      secondFactorMinutes: -1,
    });
    assert.ok(identity.expiresAt > new Date());
  });

  it("accepts a valid privileged token on the privileged verifier", async () => {
    const identity = await privilegedVerifier.verify(
      mintToken(adminInstance, ADMIN),
    );
    assert.equal(identity.domain, "privileged");
    assert.equal(identity.issuer, adminInstance.issuer);
  });

  it("rejects a public-instance token on the privileged verifier", async () => {
    const error = await rejection(
      privilegedVerifier,
      mintToken(publicInstance, ADMIN),
    );
    assert.equal(error.kind, "invalid");
  });

  it("rejects a privileged-instance token on the public verifier", async () => {
    const error = await rejection(
      publicVerifier,
      mintToken(adminInstance, WEB),
    );
    assert.equal(error.kind, "invalid");
  });

  it("rejects an expired token", async () => {
    const token = mintToken(publicInstance, WEB, {
      expiresInSeconds: -120,
      claims: {
        iat: Math.floor(Date.now() / 1000) - 300,
        nbf: Math.floor(Date.now() / 1000) - 300,
      },
    });
    assert.equal(
      (await rejection(publicVerifier, token)).reason,
      "token-expired",
    );
  });

  it("rejects a token that is not active yet", async () => {
    const future = Math.floor(Date.now() / 1000) + 600;
    const token = mintToken(publicInstance, WEB, {
      claims: { nbf: future, iat: future },
    });
    const { reason } = await rejection(publicVerifier, token);
    assert.match(reason, /token-not-active-yet|token-iat-in-the-future/);
  });

  it("rejects an invalid signature (forged with another key, same claims and kid)", async () => {
    const forger = createFakeClerkInstance("forger");
    const token = mintToken(publicInstance, WEB, {
      signWith: forger.privateKey,
    });
    assert.equal(
      (await rejection(publicVerifier, token)).reason,
      "token-invalid-signature",
    );
  });

  it("rejects a token whose payload was tampered with after signing", async () => {
    const [header, payload, signature] = mintToken(publicInstance, WEB).split(
      ".",
    );
    const claims = JSON.parse(
      Buffer.from(payload ?? "", "base64url").toString(),
    ) as Record<string, unknown>;
    claims["sub"] = "user_someone_else";
    const tampered = `${header}.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.${signature}`;
    assert.equal(
      (await rejection(publicVerifier, tampered)).reason,
      "token-invalid-signature",
    );
  });

  it("rejects the wrong issuer even with a valid signature", async () => {
    const token = mintToken(publicInstance, WEB, {
      claims: { iss: adminInstance.issuer },
    });
    assert.equal(
      (await rejection(publicVerifier, token)).reason,
      "token-invalid-issuer",
    );
  });

  it("rejects an unauthorized party and a missing azp", async () => {
    assert.equal(
      (
        await rejection(
          publicVerifier,
          mintToken(publicInstance, "https://evil.example"),
        )
      ).reason,
      "token-invalid-authorized-parties",
    );
    assert.equal(
      (
        await rejection(
          publicVerifier,
          mintToken(publicInstance, WEB, { claims: { azp: undefined } }),
        )
      ).reason,
      "token-invalid-authorized-parties",
    );
  });

  it("rejects unsigned (alg none) and HMAC tokens", async () => {
    const valid = mintToken(publicInstance, WEB).split(".");
    const noneHeader = Buffer.from(
      JSON.stringify({ alg: "none", typ: "JWT" }),
    ).toString("base64url");
    await rejection(publicVerifier, `${noneHeader}.${valid[1]}.`);
    const hsHeader = Buffer.from(
      JSON.stringify({ alg: "HS256", typ: "JWT", kid: publicInstance.kid }),
    ).toString("base64url");
    await rejection(publicVerifier, `${hsHeader}.${valid[1]}.${valid[2]}`);
  });

  it("rejects garbage input", async () => {
    await rejection(publicVerifier, "not-a-jwt");
    await rejection(publicVerifier, "a.b.c");
  });

  it("accepts only session tokens: rejects JWT-template, M2M and uncategorised tokens", async () => {
    for (const cat of [
      CLERK_TOKEN_CATEGORY.jwtTemplate,
      CLERK_TOKEN_CATEGORY.m2m,
      undefined,
    ]) {
      await rejection(
        publicVerifier,
        mintToken(publicInstance, WEB, { header: { cat } }),
      );
    }
  });

  it("rejects pending sessions", async () => {
    const token = mintToken(publicInstance, WEB, {
      claims: { sts: "pending" },
    });
    assert.equal(
      (await rejection(publicVerifier, token)).reason,
      "session-pending",
    );
  });

  it("rejects impersonation on the privileged domain but records it on the public domain", async () => {
    const act = { sub: "user_dashboard_admin" };
    assert.equal(
      (
        await rejection(
          privilegedVerifier,
          mintToken(adminInstance, ADMIN, { claims: { act } }),
        )
      ).reason,
      "impersonation-not-allowed",
    );
    const identity = await publicVerifier.verify(
      mintToken(publicInstance, WEB, { claims: { act } }),
    );
    assert.equal(identity.impersonatorSubject, "user_dashboard_admin");
  });

  it("refuses to be constructed without a complete trust configuration", () => {
    assert.throws(() =>
      createClerkSessionVerifier({
        domain: "public",
        issuer: "",
        jwtKey: publicInstance.jwtKey,
        authorizedParties: [WEB],
      }),
    );
    assert.throws(() =>
      createClerkSessionVerifier({
        domain: "public",
        issuer: publicInstance.issuer,
        authorizedParties: [WEB],
      }),
    );
    assert.throws(() =>
      createClerkSessionVerifier({
        domain: "public",
        issuer: publicInstance.issuer,
        jwtKey: publicInstance.jwtKey,
        authorizedParties: [],
      }),
    );
  });
});

describe("Clerk session verifier: JWKS (secret key) mode against a local Backend API stand-in", () => {
  let api: Awaited<ReturnType<typeof startFakeClerkBackendApi>>;
  let publicVerifier: ClerkSessionVerifier;
  let privilegedVerifier: ClerkSessionVerifier;

  before(async () => {
    api = await startFakeClerkBackendApi([publicInstance, adminInstance]);
    publicVerifier = createClerkSessionVerifier({
      domain: "public",
      issuer: publicInstance.issuer,
      secretKey: publicInstance.secretKey,
      authorizedParties: [WEB],
      apiUrl: api.url,
    });
    privilegedVerifier = createClerkSessionVerifier({
      domain: "privileged",
      issuer: adminInstance.issuer,
      secretKey: adminInstance.secretKey,
      authorizedParties: [ADMIN],
      apiUrl: api.url,
    });
  });

  after(async () => {
    await api.close();
  });

  it("verifies each instance's tokens with keys fetched using that instance's secret", async () => {
    assert.equal(
      (await publicVerifier.verify(mintToken(publicInstance, WEB))).domain,
      "public",
    );
    assert.equal(
      (await privilegedVerifier.verify(mintToken(adminInstance, ADMIN))).domain,
      "privileged",
    );
    assert.ok(api.requests() >= 2);
  });

  it("rejects cross-instance tokens: the other instance's key is never in this JWKS", async () => {
    const crossPublic = await rejection(
      privilegedVerifier,
      mintToken(publicInstance, ADMIN),
    );
    assert.equal(crossPublic.kind, "invalid");
    assert.equal(crossPublic.reason, "jwk-kid-mismatch");
    const crossAdmin = await rejection(
      publicVerifier,
      mintToken(adminInstance, WEB),
    );
    assert.equal(crossAdmin.reason, "jwk-kid-mismatch");
  });

  it("reports an unreachable Backend API as unavailable, not as a valid or invalid token", async () => {
    const unreachable = createClerkSessionVerifier({
      domain: "public",
      issuer: publicInstance.issuer,
      secretKey: "sk_test_unreachable_instance",
      authorizedParties: [WEB],
      apiUrl: "http://127.0.0.1:9",
    });
    const error = await rejection(unreachable, mintToken(publicInstance, WEB));
    assert.equal(error.kind, "unavailable");
  });
});
