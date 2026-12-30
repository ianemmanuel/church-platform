"use client";

import { Brand } from "@repo/ui/components/brand";
import { Button } from "@repo/ui/components/button";
import { BRAND } from "@repo/ui/lib/brand";
import { inter, newsreader } from "./fonts";
import "./globals.css";

/** Replaces the whole document when the root layout itself fails. */
export default function GlobalError({ retry }: { retry: () => void }) {
  return (
    <html
      lang="en"
      data-app="admin"
      className={`${inter.variable} ${newsreader.variable}`}
    >
      <body>
        <title>{`Something went wrong · ${BRAND.initials} administration`}</title>
        <main className="flex min-h-dvh flex-col items-center justify-center gap-7 px-5 text-center">
          <Brand label={BRAND.adminLabel} className="text-left" />
          <div className="space-y-2">
            <h1 className="text-2xl font-semibold tracking-tight">
              Something went wrong
            </h1>
            <p className="max-w-md text-sm leading-relaxed text-muted-foreground">
              The administration could not be shown just now. Please try again
              in a moment.
            </p>
          </div>
          <Button type="button" onClick={retry}>
            Try again
          </Button>
        </main>
      </body>
    </html>
  );
}
