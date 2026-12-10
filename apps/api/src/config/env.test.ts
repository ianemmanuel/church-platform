import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadEnv } from "./env.js";

const PUBLIC_SECRET = "sk_test_PUBLICsecretVALUEdoNotLeak123";
const ADMIN_SECRET = "sk_test_ADMINsecretVALUEdoNotLeak456";

const complete: NodeJS.ProcessEnv = {
  DATABASE_URL: "postgresql://u:dbPasswordDoNotLeak@localhost:5432/db",
  CORS_ALLOWED_ORIGINS: "http://localhost:3000,http://localhost:3001",
  CLERK_PUBLIC_ISSUER: "https://public-instance.clerk.accounts.dev",
  CLERK_PUBLIC_SECRET_KEY: PUBLIC_SECRET,
  CLERK_PUBLIC_AUTHORIZED_PARTIES: "http://localhost:3000",
  CLERK_ADMIN_ISSUER: "https://admin-instance.clerk.accounts.dev",
  CLERK_ADMIN_SECRET_KEY: ADMIN_SECRET,
  CLERK_ADMIN_AUTHORIZED_PARTIES: "http://localhost:3001",
};

function errorOf(env: NodeJS.ProcessEnv): string {
  try {
    loadEnv(env);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  assert.fail("expected loadEnv to throw");
}

describe("environment validation", () => {
  it("accepts a complete dual-instance configuration", () => {
    const env = loadEnv(complete);
    assert.deepEqual(env.CLERK_PUBLIC_AUTHORIZED_PARTIES, [
      "http://localhost:3000",
    ]);
    assert.deepEqual(env.CORS_ALLOWED_ORIGINS, [
      "http://localhost:3000",
      "http://localhost:3001",
    ]);
  });

  it("fails closed when Clerk configuration is missing or blank (as in .env.example)", () => {
    const blank = {
      ...complete,
      CLERK_PUBLIC_ISSUER: "",
      CLERK_PUBLIC_SECRET_KEY: "",
      CLERK_ADMIN_ISSUER: undefined,
      CLERK_ADMIN_SECRET_KEY: undefined,
      CLERK_ADMIN_AUTHORIZED_PARTIES: "",
    };
    const message = errorOf(blank);
    for (const name of [
      "CLERK_PUBLIC_ISSUER",
      "CLERK_PUBLIC_SECRET_KEY",
      "CLERK_ADMIN_ISSUER",
      "CLERK_ADMIN_SECRET_KEY",
      "CLERK_ADMIN_AUTHORIZED_PARTIES",
    ]) {
      assert.match(message, new RegExp(name));
    }
  });

  it("accepts a JWT public key instead of a secret key and normalises escaped newlines", () => {
    const env = loadEnv({
      ...complete,
      CLERK_ADMIN_SECRET_KEY: "",
      CLERK_ADMIN_JWT_KEY:
        "-----BEGIN PUBLIC KEY-----\\nMIIBIjAN\\n-----END PUBLIC KEY-----",
    });
    assert.equal(
      env.CLERK_ADMIN_JWT_KEY,
      "-----BEGIN PUBLIC KEY-----\nMIIBIjAN\n-----END PUBLIC KEY-----",
    );
  });

  it("refuses to let both domains trust the same Clerk instance", () => {
    assert.match(
      errorOf({
        ...complete,
        CLERK_ADMIN_ISSUER: complete.CLERK_PUBLIC_ISSUER,
      }),
      /CLERK_ADMIN_ISSUER/,
    );
    assert.match(
      errorOf({ ...complete, CLERK_ADMIN_SECRET_KEY: PUBLIC_SECRET }),
      /CLERK_ADMIN_SECRET_KEY/,
    );
    assert.match(
      errorOf({
        ...complete,
        CLERK_ADMIN_AUTHORIZED_PARTIES:
          "http://localhost:3001,http://localhost:3000",
      }),
      /CLERK_ADMIN_AUTHORIZED_PARTIES/,
    );
  });

  it("rejects malformed values: non-https issuer, origins with paths, wrong key prefix", () => {
    assert.match(
      errorOf({
        ...complete,
        CLERK_PUBLIC_ISSUER: "http://x.clerk.accounts.dev",
      }),
      /CLERK_PUBLIC_ISSUER/,
    );
    assert.match(
      errorOf({ ...complete, CORS_ALLOWED_ORIGINS: "*" }),
      /CORS_ALLOWED_ORIGINS/,
    );
    assert.match(
      errorOf({
        ...complete,
        CLERK_PUBLIC_AUTHORIZED_PARTIES: "http://localhost:3000/",
      }),
      /CLERK_PUBLIC_AUTHORIZED_PARTIES/,
    );
    assert.match(
      errorOf({ ...complete, CLERK_PUBLIC_SECRET_KEY: "pk_test_notASecret" }),
      /CLERK_PUBLIC_SECRET_KEY/,
    );
  });

  it("never echoes secret values in validation errors", () => {
    const message = errorOf({
      ...complete,
      CLERK_PUBLIC_SECRET_KEY: "sk_wrongformat_PUBLICsecretVALUEdoNotLeak123",
      CLERK_ADMIN_ISSUER: complete.CLERK_PUBLIC_ISSUER,
      DATABASE_URL: "mysql://u:dbPasswordDoNotLeak@h/db",
    });
    assert.doesNotMatch(message, /doNotLeak|PUBLICsecret|ADMINsecret/);
  });
});
