import { SignOutButton } from "@clerk/nextjs";
import { auth } from "@clerk/nextjs/server";
import type { IdentityResponse } from "@repo/types";
import { BrowserIdentityCheck } from "@/components/browser-identity-check";
import { ApiRequestError, apiGet } from "@/lib/api";

export const metadata = { title: "Your account" };

/**
 * Signed-in members only. Demonstrates both ways of calling the API with the
 * PUBLIC Clerk session token. This is authentication only: no member features yet.
 */
export default async function AccountPage() {
  await auth.protect();
  const { getToken } = await auth();

  let serverResult: string;
  try {
    // Server-to-server: no CORS involved; the token comes from the session cookie.
    const identity = await apiGet<IdentityResponse>(
      "/v1/public/identity",
      await getToken(),
    );
    serverResult = `Verified by the API: ${identity.domain} identity ${identity.subject}`;
  } catch (error) {
    serverResult =
      error instanceof ApiRequestError
        ? `Rejected (${error.status} ${error.code})`
        : "Unexpected error";
  }

  return (
    <main className="mx-auto max-w-2xl space-y-8 px-6 py-16">
      <h1 className="text-3xl font-semibold tracking-tight">Your account</h1>
      <section className="space-y-2">
        <h2 className="font-medium">API check (server)</h2>
        <p className="text-sm text-muted-foreground">{serverResult}</p>
      </section>
      <section className="space-y-2">
        <h2 className="font-medium">API check (browser)</h2>
        <BrowserIdentityCheck />
      </section>
      <SignOutButton>
        <button
          type="button"
          className="rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-accent"
        >
          Sign out
        </button>
      </SignOutButton>
    </main>
  );
}
