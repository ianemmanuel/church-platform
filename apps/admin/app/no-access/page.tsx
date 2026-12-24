import { SignOutButton } from "@clerk/nextjs";
import { auth } from "@clerk/nextjs/server";
import type { MeResponse } from "@repo/types";
import { Button } from "@repo/ui/components/button";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SignedOutPage } from "@/components/signed-out-page";
import { gateFor, type Gate } from "@/lib/access";
import { loadAdmin } from "@/lib/admin-data";

export const metadata: Metadata = { title: "No access" };

const COPY: Record<Exclude<Gate, "open">, { title: string; text: string }> = {
  "setting-up": {
    title: "Your access is being set up",
    text: "This usually takes a minute after accepting an invitation. Check again shortly.",
  },
  denied: {
    title: "This account has no access",
    text: "The administration app is by invitation only. If you were expecting access, ask the administrator to finish setting it up.",
  },
  unknown: {
    title: "We could not check your access",
    text: "The service did not answer. Wait a moment and check again.",
  },
};

/**
 * Outside the protected layout, which sends people here: it only sends them
 * back once the API grants access, so the two cannot loop.
 */
export default async function NoAccessPage() {
  await auth.protect();
  const gate = gateFor(await loadAdmin<MeResponse>("/v1/admin/me"));
  if (gate === "open") redirect("/");
  const { title, text } = COPY[gate];

  return (
    <SignedOutPage>
      <div className="max-w-md space-y-4 text-center">
        <h1 className="font-serif text-2xl font-medium tracking-tight">
          {title}
        </h1>
        <p className="text-muted-foreground">{text}</p>
        <div className="flex flex-wrap justify-center gap-3">
          {/* A full page load, so the access check runs again. */}
          <Button asChild>
            <a href="/no-access">Check again</a>
          </Button>
          <SignOutButton redirectUrl="/sign-in">
            <Button type="button" variant="outline">
              Sign out
            </Button>
          </SignOutButton>
        </div>
      </div>
    </SignedOutPage>
  );
}
