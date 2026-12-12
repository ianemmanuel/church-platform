"use client";

import { Menu, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";

const LINKS = [
  { href: "/sermons", label: "Sermons" },
  { href: "/plans", label: "Plans" },
  { href: "/announcements", label: "Announcements" },
] as const;

/** Inline links on wide screens, a disclosure menu on narrow ones. */
export function SiteNav({ account }: { account: ReactNode }) {
  const path = usePathname();
  const [openOn, setOpenOn] = useState<string | null>(null);
  // Following a link changes the path, which closes the menu.
  const open = openOn === path;

  const links = LINKS.map((item) => (
    <Link
      key={item.href}
      href={item.href}
      aria-current={path.startsWith(item.href) ? "page" : undefined}
      className="font-medium underline-offset-4 hover:underline aria-[current=page]:underline"
    >
      {item.label}
    </Link>
  ));

  return (
    <nav
      aria-label="Main"
      className="flex items-center gap-4 text-sm"
      onKeyDown={(e) => {
        if (e.key === "Escape") setOpenOn(null);
      }}
    >
      <div className="hidden items-center gap-4 sm:flex">{links}</div>
      {account}
      <button
        type="button"
        className="rounded-md border p-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:hidden"
        aria-expanded={open}
        aria-controls="mobile-menu"
        onClick={() => setOpenOn(open ? null : path)}
      >
        {open ? (
          <X aria-hidden className="size-4" />
        ) : (
          <Menu aria-hidden className="size-4" />
        )}
        <span className="sr-only">Menu</span>
      </button>
      {open && (
        <div
          id="mobile-menu"
          className="absolute inset-x-0 top-16 z-10 flex flex-col gap-4 border-b bg-background px-6 py-4 sm:hidden"
        >
          {links}
        </div>
      )}
    </nav>
  );
}
