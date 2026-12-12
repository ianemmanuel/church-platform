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

describe("rate-limit and proxy configuration", () => {
  it("defaults: forwarded headers not trusted, admin stricter than public", () => {
    const env = loadEnv(complete);
    assert.equal(env.TRUST_PROXY, false);
    assert.ok(
      env.RATE_LIMIT_ADMIN_PER_MINUTE < env.RATE_LIMIT_PUBLIC_PER_MINUTE,
    );
    assert.ok(
      env.RATE_LIMIT_ADMIN_AUTH_FAILURES_PER_15_MINUTES <
        env.RATE_LIMIT_PUBLIC_AUTH_FAILURES_PER_15_MINUTES,
    );
    assert.ok(
      env.RATE_LIMIT_ADMIN_IDENTITY_PER_MINUTE <
        env.RATE_LIMIT_PUBLIC_IDENTITY_PER_MINUTE,
    );
  });

  it("refuses TRUST_PROXY=true and malformed values; accepts hop counts and proxy lists", () => {
    assert.match(errorOf({ ...complete, TRUST_PROXY: "true" }), /TRUST_PROXY/);
    assert.match(errorOf({ ...complete, TRUST_PROXY: "*" }), /TRUST_PROXY/);
    assert.match(errorOf({ ...complete, TRUST_PROXY: "99" }), /TRUST_PROXY/);
    assert.equal(loadEnv({ ...complete, TRUST_PROXY: "1" }).TRUST_PROXY, 1);
    assert.deepEqual(
      loadEnv({ ...complete, TRUST_PROXY: "loopback, 10.0.0.0/8" }).TRUST_PROXY,
      ["loopback", "10.0.0.0/8"],
    );
  });

  it("refuses privileged limits looser than public ones", () => {
    assert.match(
      errorOf({
        ...complete,
        RATE_LIMIT_ADMIN_PER_MINUTE: "500",
        RATE_LIMIT_PUBLIC_PER_MINUTE: "100",
      }),
      /RATE_LIMIT_ADMIN_PER_MINUTE/,
    );
    assert.match(
      errorOf({ ...complete, RATE_LIMIT_GLOBAL_PER_MINUTE: "0" }),
      /RATE_LIMIT_GLOBAL_PER_MINUTE/,
    );
  });
});

describe("webhook signing secrets", () => {
  const PUBLIC_WHSEC = "whsec_cHVibGljU2VjcmV0Rm9yVGVzdHNPbmx5";
  const ADMIN_WHSEC = "whsec_YWRtaW5TZWNyZXRGb3JUZXN0c09ubHk=";

  it("are optional (endpoints then reject deliveries) and accepted when well-formed", () => {
    const unset = loadEnv(complete);
    assert.equal(unset.CLERK_PUBLIC_WEBHOOK_SIGNING_SECRET, undefined);
    const blank = loadEnv({
      ...complete,
      CLERK_ADMIN_WEBHOOK_SIGNING_SECRET: "",
    });
    assert.equal(blank.CLERK_ADMIN_WEBHOOK_SIGNING_SECRET, undefined);
    const set = loadEnv({
      ...complete,
      CLERK_PUBLIC_WEBHOOK_SIGNING_SECRET: PUBLIC_WHSEC,
      CLERK_ADMIN_WEBHOOK_SIGNING_SECRET: ADMIN_WHSEC,
    });
    assert.equal(set.CLERK_ADMIN_WEBHOOK_SIGNING_SECRET, ADMIN_WHSEC);
  });

  it("must differ between the two applications and have the whsec_ format", () => {
    assert.match(
      errorOf({
        ...complete,
        CLERK_PUBLIC_WEBHOOK_SIGNING_SECRET: PUBLIC_WHSEC,
        CLERK_ADMIN_WEBHOOK_SIGNING_SECRET: PUBLIC_WHSEC,
      }),
      /CLERK_ADMIN_WEBHOOK_SIGNING_SECRET/,
    );
    const message = errorOf({
      ...complete,
      CLERK_PUBLIC_WEBHOOK_SIGNING_SECRET: "sk_test_doNotLeakThisValue",
    });
    assert.match(message, /CLERK_PUBLIC_WEBHOOK_SIGNING_SECRET/);
    assert.doesNotMatch(message, /doNotLeak/);
  });

  it("refuses Clerk's single shared CLERK_WEBHOOK_SIGNING_SECRET fallback", () => {
    assert.match(
      errorOf({ ...complete, CLERK_WEBHOOK_SIGNING_SECRET: PUBLIC_WHSEC }),
      /CLERK_WEBHOOK_SIGNING_SECRET/,
    );
  });
});

describe("ADMIN_APP_ORIGIN (invitation redirect)", () => {
  it("defaults to the local admin app outside production", () => {
    assert.equal(loadEnv(complete).ADMIN_APP_ORIGIN, "http://localhost:3001");
  });

  it("is required, https and an admin authorized party in production (never localhost by default)", () => {
    const production = {
      ...complete,
      NODE_ENV: "production",
      CLERK_ADMIN_AUTHORIZED_PARTIES: "https://admin.church.example",
    };
    assert.match(errorOf(production), /ADMIN_APP_ORIGIN/);
    assert.match(
      errorOf({
        ...production,
        ADMIN_APP_ORIGIN: "http://admin.church.example",
      }),
      /ADMIN_APP_ORIGIN/,
    );
    assert.equal(
      loadEnv({
        ...production,
        ADMIN_APP_ORIGIN: "https://admin.church.example",
      }).ADMIN_APP_ORIGIN,
      "https://admin.church.example",
    );
  });

  it("must be a single origin the admin app is authorized for", () => {
    assert.match(
      errorOf({ ...complete, ADMIN_APP_ORIGIN: "http://localhost:3000" }),
      /ADMIN_APP_ORIGIN/,
    );
    assert.match(
      errorOf({
        ...complete,
        ADMIN_APP_ORIGIN: "http://localhost:3001/accept-invitation",
      }),
      /ADMIN_APP_ORIGIN/,
    );
    assert.match(
      errorOf({
        ...complete,
        ADMIN_APP_ORIGIN: "http://localhost:3001,http://localhost:3002",
      }),
      /ADMIN_APP_ORIGIN/,
    );
  });
});

describe("Supabase Storage configuration", () => {
  const SECRET = "sb_secret_value-never-echoed-0123456789";
  const URL_OK = "https://abcdefgh.supabase.co";

  it("is optional: unset means uploads are unavailable, not a startup failure", () => {
    const env = loadEnv(complete);
    assert.equal(env.SUPABASE_URL, undefined);
    assert.equal(env.SUPABASE_STORAGE_BUCKET, "message-media");
    assert.equal(env.MEDIA_SIGNED_READ_TTL_SECONDS, 6 * 3600);
  });

  it("accepts a project URL together with the service-role key", () => {
    const env = loadEnv({
      ...complete,
      SUPABASE_URL: URL_OK,
      SUPABASE_SERVICE_ROLE_KEY: SECRET,
    });
    assert.equal(env.SUPABASE_URL, URL_OK);
  });

  it("refuses half a configuration, without echoing the key", () => {
    assert.match(
      errorOf({ ...complete, SUPABASE_URL: URL_OK }),
      /SUPABASE_SERVICE_ROLE_KEY/,
    );
    const message = errorOf({ ...complete, SUPABASE_SERVICE_ROLE_KEY: SECRET });
    assert.match(message, /SUPABASE_URL/);
    assert.doesNotMatch(message, new RegExp(SECRET));
  });

  it("rejects malformed URLs, buckets and lifetimes", () => {
    for (const url of [
      "http://evil.example",
      "https://x.supabase.co/path",
      "https://evil.example",
    ]) {
      assert.match(
        errorOf({
          ...complete,
          SUPABASE_URL: url,
          SUPABASE_SERVICE_ROLE_KEY: SECRET,
        }),
        /SUPABASE_URL/,
        url,
      );
    }
    assert.match(
      errorOf({ ...complete, SUPABASE_STORAGE_BUCKET: "Bad Bucket!" }),
      /SUPABASE_STORAGE_BUCKET/,
    );
    assert.match(
      errorOf({ ...complete, MEDIA_SIGNED_READ_TTL_SECONDS: "5" }),
      /MEDIA_SIGNED_READ_TTL_SECONDS/,
    );
  });
});

describe("Supabase key kinds", () => {
  const URL_OK = "https://abcdefgh.supabase.co";
  const legacy = `eyJhbGciOiJIUzI1NiJ9.${Buffer.from('{"role":"service_role"}').toString("base64url")}.sig`;

  it("accepts the new secret key and the legacy service_role JWT", () => {
    for (const key of ["sb_secret_abcdef123456", legacy]) {
      const env = loadEnv({
        ...complete,
        SUPABASE_URL: URL_OK,
        SUPABASE_SERVICE_ROLE_KEY: key,
      });
      assert.equal(env.SUPABASE_SERVICE_ROLE_KEY, key);
    }
  });

  it("refuses a publishable key in the secret slot, without echoing it", () => {
    const key = "sb_publishable_neverEchoThis123";
    const message = errorOf({
      ...complete,
      SUPABASE_URL: URL_OK,
      SUPABASE_SERVICE_ROLE_KEY: key,
    });
    assert.match(message, /SUPABASE_SERVICE_ROLE_KEY/);
    assert.doesNotMatch(message, /neverEchoThis/);
  });
});

describe("Supabase URL normalisation", () => {
  it("drops trailing slashes so Storage paths are never doubled", () => {
    const env = loadEnv({
      ...complete,
      SUPABASE_URL: "https://abcdefgh.supabase.co/",
      SUPABASE_SERVICE_ROLE_KEY: "sb_secret_0123456789abcdef",
    });
    assert.equal(env.SUPABASE_URL, "https://abcdefgh.supabase.co");
  });
});
