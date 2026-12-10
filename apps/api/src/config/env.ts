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
