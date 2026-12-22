import { ClerkProvider, Show, SignInButton, UserButton } from "@clerk/nextjs";
import { Toaster } from "@repo/ui/components/sonner";
import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import "./globals.css";
import { SiteNav } from "@/components/site-nav";

export const metadata: Metadata = {
  title: {
    default: "Church Platform",
    template: "%s · Church Platform",
  },
  description:
    "Bible-based sermons, church announcements and Scripture engagement.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-dvh">
        {/* Public Clerk instance, configured from apps/web/.env.local only. */}
        <ClerkProvider>
          <header className="relative flex h-16 items-center justify-between border-b px-6">
            <Link href="/" className="font-semibold tracking-tight">
              Church Platform
            </Link>
            <SiteNav
              account={
                <Suspense>
                  <Show when="signed-out">
                    <SignInButton>
                      <button
                        type="button"
                        className="font-medium hover:underline"
                      >
                        Sign in
                      </button>
                    </SignInButton>
                  </Show>
                  <Show when="signed-in">
                    <Link
                      href="/account"
                      className="font-medium hover:underline"
                    >
                      Account
                    </Link>
                    <UserButton />
                  </Show>
                </Suspense>
              }
            />
          </header>
          {children}
        </ClerkProvider>
        <Toaster />
      </body>
    </html>
  );
}
