import { Brand } from "@repo/ui/components/brand";
import { BRAND } from "@repo/ui/lib/brand";
import type { ReactNode } from "react";

/** The frame around sign-in and invitation acceptance. */
export function SignedOutPage({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-dvh grid-rows-[auto_1fr] lg:grid-cols-[minmax(20rem,2fr)_3fr] lg:grid-rows-1">
      <header className="flex flex-col justify-between bg-sidebar px-6 py-5 text-sidebar-accent-foreground lg:p-12">
        <Brand label={BRAND.adminLabel} />
        <div className="hidden max-w-sm lg:block">
          <p className="font-serif text-3xl leading-snug text-balance italic">
            “Therefore go and make disciples of all nations.”
          </p>
          <p className="mt-3 text-sm text-gold">Matthew 28:19</p>
        </div>
      </header>
      <main
        id="content"
        className="flex items-center justify-center px-4 py-10 sm:p-10"
      >
        {children}
      </main>
    </div>
  );
}
