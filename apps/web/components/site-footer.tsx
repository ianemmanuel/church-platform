import { Brand } from "@repo/ui/components/brand";
import { BRAND } from "@repo/ui/lib/brand";
import Link from "next/link";
import { SITE_CONTENT } from "@/lib/site-content";

const GROUPS = [
  {
    title: "Explore",
    links: [
      { href: "/sermons", label: "Sermons" },
      { href: "/plans", label: "Reading plans" },
      { href: "/announcements", label: "Announcements" },
    ],
  },
  {
    title: "Your account",
    links: [
      { href: "/account", label: "Account" },
      { href: "/account/notes", label: "Your notes" },
    ],
  },
] as const;

export function SiteFooter() {
  const { footerVerse } = SITE_CONTENT;
  return (
    <footer className="mt-20 bg-sidebar text-sidebar-foreground sm:mt-28">
      <div className="mx-auto grid max-w-6xl gap-12 px-5 py-14 sm:px-8 md:grid-cols-[1.4fr_1fr_1fr] md:py-16">
        <div className="space-y-6">
          <Brand
            label={BRAND.publicLabel}
            className="text-sidebar-accent-foreground"
          />
          <figure className="max-w-sm">
            <blockquote className="font-serif text-xl leading-snug text-balance text-sidebar-accent-foreground italic">
              “{footerVerse.text}”
            </blockquote>
            <figcaption className="mt-2 text-sm text-gold">
              {footerVerse.reference}
            </figcaption>
          </figure>
        </div>
        {GROUPS.map((group) => (
          <nav key={group.title} aria-label={group.title}>
            <h2 className="text-sm font-semibold text-sidebar-accent-foreground">
              {group.title}
            </h2>
            <ul className="mt-3">
              {group.links.map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    className="inline-flex min-h-11 items-center text-sm underline-offset-4 outline-none hover:text-sidebar-accent-foreground hover:underline focus-visible:ring-[3px] focus-visible:ring-ring md:min-h-9"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="border-t border-sidebar-border">
        <p className="mx-auto max-w-6xl px-5 py-6 text-sm text-sidebar-muted sm:px-8">
          © {BRAND.name}
        </p>
      </div>
    </footer>
  );
}
