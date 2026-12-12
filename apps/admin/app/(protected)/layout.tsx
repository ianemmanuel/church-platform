import { auth } from "@clerk/nextjs/server";
import { SignOutButton, UserButton } from "@clerk/nextjs";
import type { MeResponse } from "@repo/types";
import Link from "next/link";
import type { ReactNode } from "react";
import { loadAdmin } from "@/lib/admin-data";
import { visibleSections } from "@/lib/navigation";

/**
 * Everything in this route group requires a signed-in PRIVILEGED Clerk
 * session. Each page also calls auth.protect() itself, because layouts are
 * not re-run on every navigation.
 *
 * Signing in is authentication only. The navigation reflects the
 * permissions the API reports; the API authorizes every page and action
 * again, so hiding a link is never the protection.
 */
export default async function ProtectedLayout({
  children,
}: {
  children: ReactNode;
}) {
  await auth.protect();
  const me = await loadAdmin<MeResponse>("/v1/admin/me");
  const sections = visibleSections(me.ok ? me.data.permissions : []);

  return (
    <div className="min-h-dvh">
      <header className="flex min-h-16 flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b bg-card px-6 py-3">
        <nav className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
          <span className="font-semibold tracking-tight">Administration</span>
          {sections.map((s) => (
            <Link key={s.href} href={s.href} className="hover:underline">
              {s.label}
            </Link>
          ))}
        </nav>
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
