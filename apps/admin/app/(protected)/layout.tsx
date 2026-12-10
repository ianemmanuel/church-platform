import { auth } from "@clerk/nextjs/server";
import { SignOutButton, UserButton } from "@clerk/nextjs";
import type { ReactNode } from "react";

/**
 * Everything in this route group requires a signed-in PRIVILEGED Clerk
 * session. Each page also calls auth.protect() itself, because layouts are
 * not re-run on every navigation.
 *
 * Being signed in here is authentication only. Authorization (platform owner
 * vs pastor, permissions) is enforced by the API from Phase 3 onward.
 */
export default async function ProtectedLayout({
  children,
}: {
  children: ReactNode;
}) {
  await auth.protect();

  return (
    <div className="min-h-dvh">
      <header className="flex h-16 items-center justify-between border-b bg-card px-6">
        <span className="font-semibold tracking-tight">Administration</span>
        <div className="flex items-center gap-4 text-sm">
          <SignOutButton>
            <button type="button" className="font-medium hover:underline">
              Sign out
            </button>
          </SignOutButton>
          <UserButton />
        </div>
      </header>
      {children}
    </div>
  );
}
