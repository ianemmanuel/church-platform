import { ClerkProvider } from "@clerk/nextjs";
import { Toaster } from "@repo/ui/components/sonner";
import { BRAND } from "@repo/ui/lib/brand";
import { clerkAppearance } from "@repo/ui/lib/clerk-appearance";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { inter, newsreader, newsreaderItalic } from "./fonts";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: `${BRAND.initials} administration`,
    template: `%s · ${BRAND.initials} administration`,
  },
  description: `Administration for ${BRAND.name}.`,
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      data-app="admin"
      className={`${inter.variable} ${newsreader.variable} ${newsreaderItalic.variable}`}
    >
      <body className="min-h-dvh">
        {/* Privileged Clerk instance, configured from apps/admin/.env.local only. */}
        <ClerkProvider appearance={clerkAppearance}>{children}</ClerkProvider>
        <Toaster />
      </body>
    </html>
  );
}
