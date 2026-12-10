import { auth } from "@clerk/nextjs/server";
import type { IdentityResponse } from "@repo/types";
import { ShieldCheck } from "lucide-react";
import { BrowserIdentityCheck } from "@/components/browser-identity-check";
import { ApiRequestError, apiGet } from "@/lib/api";

export default async function AdminHomePage() {
  await auth.protect();
  const { getToken } = await auth();

  let serverResult: string;
  try {
    // Server-to-server call with the PRIVILEGED Clerk session token.
    const identity = await apiGet<IdentityResponse>(
      "/v1/admin/identity",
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
    <main className="flex min-h-[calc(100dvh-4rem)] items-center justify-center p-6">
      <section className="w-full max-w-md space-y-6 rounded-xl border bg-card p-8 shadow-sm">
        <ShieldCheck aria-hidden className="size-8 text-muted-foreground" />
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold tracking-tight">
            Administration
          </h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            You are signed in to the privileged identity domain. Roles and
            permissions (platform owner, pastor) are not implemented yet, so
            this workspace grants no privileged capabilities.
          </p>
        </div>
        <div className="space-y-2">
          <h2 className="text-sm font-medium">API check (server)</h2>
          <p className="text-sm text-muted-foreground">{serverResult}</p>
        </div>
        <div className="space-y-2">
          <h2 className="text-sm font-medium">API check (browser)</h2>
          <BrowserIdentityCheck />
        </div>
      </section>
    </main>
  );
}
