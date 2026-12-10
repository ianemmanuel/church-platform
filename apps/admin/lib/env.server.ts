import "server-only";
import { z } from "zod";

/**
 * Server-side configuration for this app's Clerk instance: the privileged
 * instance, and only that one. Each Next.js app loads its own .env.local, so
 * the two apps never share Clerk credentials.
 *
 * Validated at startup (instrumentation.ts). Errors name the variables but
 * never print their values.
 */
const schema = z.object({
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: z
    .string()
    .regex(
      /^pk_(test|live)_\S+$/,
      "must be a Clerk publishable key (pk_test_… / pk_live_…)",
    ),
  CLERK_SECRET_KEY: z
    .string()
    .regex(
      /^sk_(test|live)_\S+$/,
      "must be a Clerk secret key (sk_test_… / sk_live_…)",
    ),
  CLERK_AUTHORIZED_PARTIES: z
    .string()
    .transform((value) =>
      value
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean),
    )
    .pipe(z.array(z.url()).min(1, "must list this app's origin")),
  NEXT_PUBLIC_API_URL: z.url(),
});

export type ServerEnv = z.infer<typeof schema>;

export function loadServerEnv(
  source: NodeJS.ProcessEnv = process.env,
): ServerEnv {
  const result = schema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
    throw new Error(
      `[admin] Invalid Clerk/API configuration in apps/admin/.env.local:\n${problems}`,
    );
  }
  return result.data;
}
