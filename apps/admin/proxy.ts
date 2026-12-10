import { clerkMiddleware } from "@clerk/nextjs/server";

/**
 * Clerk's request handling for this app's instance (Next.js 16 "proxy").
 *
 * Deliberately NOT an access-control layer: following Clerk's current
 * guidance, every protected page, layout and route handler calls
 * `auth.protect()` itself (enforced by @clerk/eslint-plugin).
 * `authorizedParties` pins session tokens to this app's own origin(s).
 */
export default clerkMiddleware(
  () => undefined,
  () => {
    const authorizedParties = (process.env["CLERK_AUTHORIZED_PARTIES"] ?? "")
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean);
    // An empty list would make Clerk skip the azp check: fail closed instead.
    if (authorizedParties.length === 0) {
      throw new Error("CLERK_AUTHORIZED_PARTIES is not configured");
    }
    return { authorizedParties };
  },
);

export const config = {
  matcher: [
    // Skip Next.js internals and all static files, unless found in search params
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    // Always run for API routes
    "/(api|trpc)(.*)",
    // Always run for Clerk-specific frontend API routes
    "/__clerk/(.*)",
  ],
};
