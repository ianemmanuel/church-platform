"use client";

import { Brand } from "@repo/ui/components/brand";
import { Button } from "@repo/ui/components/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@repo/ui/components/sheet";
import { BRAND } from "@repo/ui/lib/brand";
import { cn } from "@repo/ui/lib/utils";
import { MenuIcon, SearchIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useSyncExternalStore, type ReactNode } from "react";

const LINKS = [
  { href: "/", label: "Home" },
  { href: "/sermons", label: "Sermons" },
  { href: "/plans", label: "Reading plans" },
  { href: "/announcements", label: "Announcements" },
  { href: "/about", label: "About" },
] as const;

/** These pages ask signed-out visitors to sign in. */
const ACCOUNT_LINKS = [
  { href: "/account", label: "Your account" },
  { href: "/account/notes", label: "Your notes" },
  { href: "/account/saved", label: "Saved sermons" },
  { href: "/account/directory", label: "Member directory" },
] as const;

const onScroll = (notify: () => void) => {
  window.addEventListener("scroll", notify, { passive: true });
  return () => window.removeEventListener("scroll", notify);
};

/**
 * Transparent over the home page's photograph, solid once scrolled and on
 * every other page. Inline links on wide screens, a sheet on narrow ones.
 */
export function SiteHeader({ account }: { account: ReactNode }) {
  const path = usePathname();
  const scrolled = useSyncExternalStore(
    onScroll,
    () => window.scrollY > 12,
    () => false,
  );
  const overPhoto = path === "/" && !scrolled;
  // The menu belongs to the page it was opened on: following a link closes it.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const isCurrent = (href: string) =>
    href === "/" ? path === "/" : path.startsWith(href);

  return (
    <header
      className={cn(
        "sticky top-0 z-40 border-b transition-[background-color,border-color,box-shadow,color] duration-(--duration-slow) ease-calm",
        overPhoto
          ? "on-navy border-transparent text-on-photo"
          : "border-border bg-background/95 text-foreground shadow-resting backdrop-blur-md",
      )}
    >
      <div className="mx-auto flex h-18 max-w-6xl items-center justify-between gap-4 px-5 sm:px-8">
        <Link
          href="/"
          className="rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
        >
          <Brand label={BRAND.publicLabel} />
        </Link>

        <nav aria-label="Main" className="hidden lg:block">
          <ul className="flex items-center gap-1 xl:gap-3">
            {LINKS.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={isCurrent(item.href) ? "page" : undefined}
                  className="relative block rounded-md px-3 py-2.5 text-sm font-medium outline-none after:absolute after:inset-x-3 after:bottom-1 after:h-0.5 after:origin-left after:scale-x-0 after:rounded-full after:bg-gold after:transition-transform after:duration-(--duration-slow) after:ease-calm hover:after:scale-x-100 focus-visible:ring-[3px] focus-visible:ring-ring aria-[current=page]:after:scale-x-100"
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex items-center gap-1.5">
          <Button
            asChild
            variant="ghost"
            size="icon"
            className={cn(
              overPhoto && "hover:bg-on-photo/15 hover:text-on-photo",
            )}
          >
            <Link href="/sermons#search">
              <SearchIcon aria-hidden />
              <span className="sr-only">Search sermons</span>
            </Link>
          </Button>
          <div className="flex items-center gap-2 text-sm">{account}</div>

          <Sheet
            open={openOn === path}
            onOpenChange={(open) => setOpenOn(open ? path : null)}
          >
            <SheetTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className={cn(
                  "lg:hidden",
                  overPhoto && "hover:bg-on-photo/15 hover:text-on-photo",
                )}
              >
                <MenuIcon aria-hidden className="size-5" />
                <span className="sr-only">Menu</span>
              </Button>
            </SheetTrigger>
            <SheetContent className="w-[min(20rem,85vw)] bg-background">
              <SheetHeader className="border-b py-5 pr-14 pl-5">
                <SheetTitle>
                  <Brand label={BRAND.publicLabel} />
                </SheetTitle>
                <SheetDescription className="sr-only">
                  Pages of this site
                </SheetDescription>
              </SheetHeader>
              <nav aria-label="Menu" className="px-3">
                <ul className="grid gap-1">
                  {LINKS.map((item) => (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        aria-current={isCurrent(item.href) ? "page" : undefined}
                        onClick={() => setOpenOn(null)}
                        className="block rounded-md px-3 py-3 font-serif text-xl outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring aria-[current=page]:bg-ivory aria-[current=page]:text-gold-strong"
                      >
                        {item.label}
                      </Link>
                    </li>
                  ))}
                </ul>
                <ul className="mt-4 grid gap-1 border-t pt-4">
                  {ACCOUNT_LINKS.map((item) => (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        onClick={() => setOpenOn(null)}
                        className="block rounded-md px-3 py-3 font-medium outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring"
                      >
                        {item.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  );
}
