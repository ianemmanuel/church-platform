import { z } from "zod";

const LOG_LEVELS = [
  "fatal",
  "error",
  "warn",
  "info",
  "debug",
  "trace",
  "silent",
] as const;

/** Empty strings (e.g. `KEY=` in .env) are treated as "not set". */
const optionalString = z
  .string()
  .optional()
  .transform((value) =>
    value === undefined || value.trim() === "" ? undefined : value.trim(),
  );

/** Comma-separated list of exact origins, e.g. `http://localhost:3000`. */
const originList = z
  .string()
  .optional()
  .transform((value, ctx) => {
    const items = (value ?? "")
      .split(",")
      .map((item) => item.trim())
      .filter((item) => item !== "");

    for (const item of items) {
      let origin: string | undefined;
      try {
        origin = new URL(item).origin;
      } catch {
        origin = undefined;
      }
      if (origin !== item) {
        ctx.addIssue({
          code: "custom",
          message:
            "must be a comma-separated list of origins (scheme://host[:port], no path or trailing slash)",
        });
        return z.NEVER;
      }
    }
    return items;
  });

/** A Clerk instance's issuer: its Frontend API URL, e.g. https://xyz.clerk.accounts.dev */
const clerkIssuer = optionalString.refine(
  (value) => {
    if (value === undefined) return true;
    try {
      const url = new URL(value);
      return url.protocol === "https:" && url.origin === value;
    } catch {
      return false;
    }
  },
  { message: "must be the instance's https Frontend API URL with no path" },
);

const clerkSecretKey = optionalString.refine(
  (value) => value === undefined || /^sk_(test|live)_\S+$/.test(value),
  { message: "must be a Clerk secret key (sk_test_… or sk_live_…)" },
);

/** PEM public key. .env files may store newlines as literal `\n`. */
const clerkJwtKey = optionalString
  .transform((value) => value?.replace(/\\n/g, "\n"))
  .refine(
    (value) =>
      value === undefined ||
      /-----BEGIN PUBLIC KEY-----[\s\S]+-----END PUBLIC KEY-----/.test(value),
    { message: "must be a PEM public key (-----BEGIN PUBLIC KEY-----…)" },
  );

const limit = (fallback: number) =>
  z.coerce.number().int().min(1).max(1_000_000).default(fallback);

/**
 * Express "trust proxy". Default `false`: the client IP is the TCP peer and
 * X-Forwarded-For is ignored. Behind a reverse proxy set the exact hop count
 * (e.g. `1`) or the proxies' addresses/CIDRs. `true` (trust every hop) is
 * refused because it lets clients choose their own IP.
 */
const trustProxy = z
  .string()
  .default("false")
  .transform((value, ctx): false | number | string[] => {
    const raw = value.trim();
    if (raw === "false" || raw === "") return false;
    if (/^\d+$/.test(raw)) {
      const hops = Number(raw);
      if (hops <= 10) return hops;
    } else if (raw !== "true") {
      const items = raw
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
      const isProxyAddress = (item: string) =>
        /^[0-9A-Fa-f:.]+(\/\d{1,3})?$/.test(item) ||
        ["loopback", "linklocal", "uniquelocal"].includes(item);
      if (items.length > 0 && items.every(isProxyAddress)) {
        return items;
      }
    }
    ctx.addIssue({
      code: "custom",
      message:
        "must be false, a hop count (0-10), or a comma-separated list of proxy IPs/CIDRs (never true)",
    });
    return z.NEVER;
  });

const envSchema = z
  .object({
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
    HOST: z.string().min(1).default("0.0.0.0"),
    PORT: z.coerce.number().int().min(1).max(65_535).default(4000),
    LOG_LEVEL: z.enum(LOG_LEVELS).default("info"),
    DATABASE_URL: z
      .url({ protocol: /^postgres(ql)?$/ })
      .describe("PostgreSQL connection string"),
    DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).optional(),
    SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().min(0).default(10_000),

    // Browser origins allowed to call the API cross-origin. Empty: no CORS.
    CORS_ALLOWED_ORIGINS: originList,

    // Express client-IP resolution (see trustProxy above).
    TRUST_PROXY: trustProxy,

    // Rate limiting. "postgres" shares counters across API instances (the
    // only option allowed in production); "memory" is per process.
    RATE_LIMIT_STORE: z.enum(["postgres", "memory"]).default("postgres"),
    RATE_LIMIT_GLOBAL_PER_MINUTE: limit(600),
    RATE_LIMIT_PUBLIC_PER_MINUTE: limit(300),
    RATE_LIMIT_ADMIN_PER_MINUTE: limit(120),
    RATE_LIMIT_PUBLIC_AUTH_FAILURES_PER_15_MINUTES: limit(30),
    RATE_LIMIT_ADMIN_AUTH_FAILURES_PER_15_MINUTES: limit(10),
    RATE_LIMIT_PUBLIC_IDENTITY_PER_MINUTE: limit(60),
    RATE_LIMIT_ADMIN_IDENTITY_PER_MINUTE: limit(30),

    // Public Clerk instance (apps/web).
    CLERK_PUBLIC_ISSUER: clerkIssuer,
    CLERK_PUBLIC_SECRET_KEY: clerkSecretKey,
    CLERK_PUBLIC_JWT_KEY: clerkJwtKey,
    CLERK_PUBLIC_AUTHORIZED_PARTIES: originList,

    // Privileged Clerk instance (apps/admin).
    CLERK_ADMIN_ISSUER: clerkIssuer,
    CLERK_ADMIN_SECRET_KEY: clerkSecretKey,
    CLERK_ADMIN_JWT_KEY: clerkJwtKey,
    CLERK_ADMIN_AUTHORIZED_PARTIES: originList,
  })
  .superRefine((env, ctx) => {
    // Fail closed: each identity domain must be fully configured. Missing
    // configuration never disables authentication.
    for (const prefix of ["CLERK_PUBLIC", "CLERK_ADMIN"] as const) {
      if (env[`${prefix}_ISSUER`] === undefined) {
        ctx.addIssue({
          code: "custom",
          path: [`${prefix}_ISSUER`],
          message: "is required",
        });
      }
      if (
        env[`${prefix}_SECRET_KEY`] === undefined &&
        env[`${prefix}_JWT_KEY`] === undefined
      ) {
        ctx.addIssue({
          code: "custom",
          path: [`${prefix}_SECRET_KEY`],
          message: `is required (or set ${prefix}_JWT_KEY for networkless verification)`,
        });
      }
      if (env[`${prefix}_AUTHORIZED_PARTIES`].length === 0) {
        ctx.addIssue({
          code: "custom",
          path: [`${prefix}_AUTHORIZED_PARTIES`],
          message: "must list at least one frontend origin",
        });
      }
    }

    if (env.NODE_ENV === "production" && env.RATE_LIMIT_STORE !== "postgres") {
      ctx.addIssue({
        code: "custom",
        path: ["RATE_LIMIT_STORE"],
        message:
          "must be postgres in production (limits must be shared across instances)",
      });
    }
    // Privileged limits are never looser than public ones.
    for (const [admin, pub] of [
      ["RATE_LIMIT_ADMIN_PER_MINUTE", "RATE_LIMIT_PUBLIC_PER_MINUTE"],
      [
        "RATE_LIMIT_ADMIN_AUTH_FAILURES_PER_15_MINUTES",
        "RATE_LIMIT_PUBLIC_AUTH_FAILURES_PER_15_MINUTES",
      ],
      [
        "RATE_LIMIT_ADMIN_IDENTITY_PER_MINUTE",
        "RATE_LIMIT_PUBLIC_IDENTITY_PER_MINUTE",
      ],
    ] as const) {
      if (env[admin] > env[pub]) {
        ctx.addIssue({
          code: "custom",
          path: [admin],
          message: `must not exceed ${pub}`,
        });
      }
    }

    // The two domains must be backed by two different Clerk instances.
    const same = (a: string | undefined, b: string | undefined) =>
      a !== undefined && a === b;
    if (same(env.CLERK_PUBLIC_ISSUER, env.CLERK_ADMIN_ISSUER)) {
      ctx.addIssue({
        code: "custom",
        path: ["CLERK_ADMIN_ISSUER"],
        message:
          "must differ from CLERK_PUBLIC_ISSUER (two separate instances)",
      });
    }
    if (same(env.CLERK_PUBLIC_SECRET_KEY, env.CLERK_ADMIN_SECRET_KEY)) {
      ctx.addIssue({
        code: "custom",
        path: ["CLERK_ADMIN_SECRET_KEY"],
        message: "must differ from CLERK_PUBLIC_SECRET_KEY",
      });
    }
    if (same(env.CLERK_PUBLIC_JWT_KEY, env.CLERK_ADMIN_JWT_KEY)) {
      ctx.addIssue({
        code: "custom",
        path: ["CLERK_ADMIN_JWT_KEY"],
        message: "must differ from CLERK_PUBLIC_JWT_KEY",
      });
    }
    const overlap = env.CLERK_PUBLIC_AUTHORIZED_PARTIES.filter((origin) =>
      env.CLERK_ADMIN_AUTHORIZED_PARTIES.includes(origin),
    );
    if (overlap.length > 0) {
      ctx.addIssue({
        code: "custom",
        path: ["CLERK_ADMIN_AUTHORIZED_PARTIES"],
        message: `must not share origins with CLERK_PUBLIC_AUTHORIZED_PARTIES (${overlap.join(", ")})`,
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

/**
 * Parses and validates the process environment.
 * Throws a readable error listing every invalid variable by name only. Values
 * (which may be secrets) are never included.
 */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(source);

  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }

  return result.data;
}
