import { ClerkProvider } from "@clerk/nextjs";
import { Toaster } from "@repo/ui/components/sonner";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Administration",
    template: "%s · Church Platform Administration",
  },
  description: "Privileged administration for the church platform.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-dvh bg-muted/40">
        {/* Privileged Clerk instance, configured from apps/admin/.env.local only. */}
        <ClerkProvider>{children}</ClerkProvider>
        <Toaster />
      </body>
    </html>
  );
}
