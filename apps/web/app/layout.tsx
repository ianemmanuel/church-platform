import { ClerkProvider, Show, SignInButton, UserButton } from "@clerk/nextjs";
import { Button } from "@repo/ui/components/button";
import { Toaster } from "@repo/ui/components/sonner";
import { BRAND } from "@repo/ui/lib/brand";
import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { inter, newsreader } from "./fonts";
import "./globals.css";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { clerkAppearance } from "@/lib/clerk-appearance";
import { SITE_CONTENT } from "@/lib/site-content";

export const metadata: Metadata = {
  title: { default: BRAND.name, template: `%s · ${BRAND.name}` },
  description: SITE_CONTENT.description,
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${newsreader.variable}`}>
      <body className="flex min-h-dvh flex-col">
        {/* Public Clerk instance, configured from apps/web/.env.local only. */}
        <ClerkProvider appearance={clerkAppearance}>
          <a
            href="#content"
            className="fixed top-2 left-2 z-50 -translate-y-20 rounded-md bg-primary px-4 py-3 text-sm font-medium text-primary-foreground focus:translate-y-0"
          >
            Skip to content
          </a>
          <SiteHeader
            account={
              <Suspense>
                <Show when="signed-out">
                  <SignInButton>
                    <Button type="button">Sign in</Button>
                  </SignInButton>
                </Show>
                <Show when="signed-in">
                  <Link
                    href="/account"
                    className="hidden min-h-11 items-center rounded-md px-2 font-medium sm:inline-flex underline-offset-4 outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring"
                  >
                    Account
                  </Link>
                  <UserButton />
                </Show>
              </Suspense>
            }
          />
          <div className="flex-1">{children}</div>
          <SiteFooter />
        </ClerkProvider>
        <Toaster />
      </body>
    </html>
  );
}
