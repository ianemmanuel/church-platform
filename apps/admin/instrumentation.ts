/**
 * Runs once when the Next.js server starts. Missing or malformed Clerk
 * configuration stops the server instead of silently running without auth.
 */
export async function register(): Promise<void> {
  // eslint-disable-next-line turbo/no-undeclared-env-vars -- set by Next.js itself, not configuration
  if (process.env["NEXT_RUNTIME"] === "nodejs") {
    const { loadServerEnv } = await import("./lib/env.server");
    loadServerEnv();
  }
}
