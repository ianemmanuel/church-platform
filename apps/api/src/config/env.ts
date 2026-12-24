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

/** Svix/Standard Webhooks signing secret, e.g. whsec_… */
const webhookSecret = optionalString.refine(
  (value) => value === undefined || /^whsec_[A-Za-z0-9+/=]+$/.test(value),
  { message: "must be a Clerk webhook signing secret (whsec_…)" },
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

/** Local admin app (apps/admin dev server). Never used in production. */
const DEV_ADMIN_APP_ORIGIN = "http://localhost:3001";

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

    // Origin of apps/admin. Invitations return invitees to
    // <origin>/accept-invitation. Required in production; defaults to
    // http://localhost:3001 elsewhere.
    ADMIN_APP_ORIGIN: originList,

    // Express client-IP resolution (see trustProxy above).
    TRUST_PROXY: trustProxy,

    // Rate limiting (express-rate-limit, in-memory counters per process).
    RATE_LIMIT_GLOBAL_PER_MINUTE: limit(600),
    RATE_LIMIT_PUBLIC_PER_MINUTE: limit(300),
    RATE_LIMIT_ADMIN_PER_MINUTE: limit(120),
    RATE_LIMIT_PUBLIC_AUTH_FAILURES_PER_15_MINUTES: limit(30),
    RATE_LIMIT_ADMIN_AUTH_FAILURES_PER_15_MINUTES: limit(10),
    RATE_LIMIT_PUBLIC_IDENTITY_PER_MINUTE: limit(60),
    RATE_LIMIT_ADMIN_IDENTITY_PER_MINUTE: limit(30),
    RATE_LIMIT_WEBHOOK_PER_MINUTE: limit(300),
    // Unauthenticated public reading routes (/v1/content), per IP. The web
    // app's server shares one IP, so this is generous.
    RATE_LIMIT_CONTENT_PER_MINUTE: limit(600),
    // A member's own changes (plan progress, notes), per verified identity.
    RATE_LIMIT_MEMBER_WRITE_PER_MINUTE: limit(30),
    // Comments posted, edited or reported, per verified identity.
    RATE_LIMIT_COMMENT_WRITE_PER_MINUTE: limit(10),
    // Member directory searches and lookups, per verified identity.
    RATE_LIMIT_DIRECTORY_READ_PER_MINUTE: limit(20),
    // Anonymous view and read records, per client IP.
    RATE_LIMIT_ENGAGEMENT_PER_MINUTE: limit(120),

    // Supabase Storage for sermon cover images. SERVER-ONLY: the service-role
    // key bypasses all row-level security and must never reach a browser, a
    // log or a response. Both unset: uploads answer 503 and the rest of the
    // API works. Setting only one of them stops startup.
    SUPABASE_URL: optionalString
      .refine(
        (value) =>
          value === undefined ||
          /^https:\/\/[a-z0-9-]+\.supabase\.(co|in)\/?$/.test(value) ||
          /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/.test(value),
        { message: "must be the project URL, https://<ref>.supabase.co" },
      )
      // A trailing slash would build `//storage/v1/...` and be routed to the
      // wrong Supabase service; store the URL without it.
      .transform((value) => value?.replace(/\/+$/, "")),
    // The secret key: a new `sb_secret_…` key or the legacy `service_role`
    // JWT. A publishable/anon key here would silently break uploads, so it is
    // refused by name.
    SUPABASE_SERVICE_ROLE_KEY: optionalString.refine(
      (value) =>
        value === undefined ||
        value.startsWith("sb_secret_") ||
        /^eyJ[\w-]+\.[\w-]+\.[\w-]+$/.test(value),
      {
        message:
          "must be the SECRET key (sb_secret_…) or the legacy service_role JWT, not the publishable/anon key",
      },
    ),
    // Private bucket for message media (created by `pnpm storage:setup`).
    SUPABASE_STORAGE_BUCKET: z
      .string()
      .regex(/^[a-z0-9][a-z0-9-]{2,62}$/, "must be a bucket name")
      .default("message-media"),
    // Lifetime of signed read URLs for cover images.
    MEDIA_SIGNED_READ_TTL_SECONDS: z.coerce
      .number()
      .int()
      .min(300)
      .max(7 * 24 * 3600)
      .default(6 * 3600),

    // Clerk webhook signing secrets, one per Clerk application (Dashboard →
    // Webhooks → endpoint → Signing Secret). Optional: while unset, that
    // webhook route rejects every delivery with 503 (fail closed).
    CLERK_PUBLIC_WEBHOOK_SIGNING_SECRET: webhookSecret,
    CLERK_ADMIN_WEBHOOK_SIGNING_SECRET: webhookSecret,
    // Clerk's SDK falls back to this single shared variable; refused so the
    // two applications can never share a secret by accident.
    CLERK_WEBHOOK_SIGNING_SECRET: optionalString,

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
    const same = (a: string | undefined, b: string | undefined) =>
      a !== undefined && a === b;

    // Storage is all-or-nothing: half a configuration is a mistake.
    if (
      (env.SUPABASE_URL === undefined) !==
      (env.SUPABASE_SERVICE_ROLE_KEY === undefined)
    ) {
      ctx.addIssue({
        code: "custom",
        path: [
          env.SUPABASE_URL === undefined
            ? "SUPABASE_URL"
            : "SUPABASE_SERVICE_ROLE_KEY",
        ],
        message:
          "SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set together",
      });
    }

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

    if (env.ADMIN_APP_ORIGIN.length > 1) {
      ctx.addIssue({
        code: "custom",
        path: ["ADMIN_APP_ORIGIN"],
        message: "must be a single origin",
      });
    }
    const adminOrigin = env.ADMIN_APP_ORIGIN[0];
    if (env.NODE_ENV === "production") {
      if (adminOrigin === undefined || !adminOrigin.startsWith("https://")) {
        ctx.addIssue({
          code: "custom",
          path: ["ADMIN_APP_ORIGIN"],
          message: "is required in production and must use https",
        });
      }
    }
    const effectiveAdminOrigin = adminOrigin ?? DEV_ADMIN_APP_ORIGIN;
    if (
      env.CLERK_ADMIN_AUTHORIZED_PARTIES.length > 0 &&
      !env.CLERK_ADMIN_AUTHORIZED_PARTIES.includes(effectiveAdminOrigin)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["ADMIN_APP_ORIGIN"],
        message: "must be one of CLERK_ADMIN_AUTHORIZED_PARTIES",
      });
    }

    if (env.CLERK_WEBHOOK_SIGNING_SECRET !== undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["CLERK_WEBHOOK_SIGNING_SECRET"],
        message:
          "must not be set; use CLERK_PUBLIC_WEBHOOK_SIGNING_SECRET and CLERK_ADMIN_WEBHOOK_SIGNING_SECRET",
      });
    }
    if (
      same(
        env.CLERK_PUBLIC_WEBHOOK_SIGNING_SECRET,
        env.CLERK_ADMIN_WEBHOOK_SIGNING_SECRET,
      )
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["CLERK_ADMIN_WEBHOOK_SIGNING_SECRET"],
        message: "must differ from CLERK_PUBLIC_WEBHOOK_SIGNING_SECRET",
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

export type Env = Omit<z.infer<typeof envSchema>, "ADMIN_APP_ORIGIN"> & {
  /** Single origin of apps/admin (default http://localhost:3001 outside production). */
  ADMIN_APP_ORIGIN: string;
};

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

  const { ADMIN_APP_ORIGIN: adminOrigin, ...rest } = result.data;
  return { ...rest, ADMIN_APP_ORIGIN: adminOrigin[0] ?? DEV_ADMIN_APP_ORIGIN };
}
