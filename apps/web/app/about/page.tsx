import { canonical } from "@/lib/seo";
import { Button } from "@repo/ui/components/button";
import { MoreLink } from "@repo/ui/components/links";
import { BRAND } from "@repo/ui/lib/brand";
import {
  BookMarkedIcon,
  BookOpenIcon,
  MegaphoneIcon,
  MessagesSquareIcon,
} from "lucide-react";
import type { Metadata } from "next";
import Image from "next/image";
import type { ReactNode } from "react";
import { ChurchInfo, ToBeAnnounced } from "@/components/church-info";
import { PageMain } from "@/components/page";
import { CHURCH_DETAILS } from "@/lib/church-details";
import { SITE_CONTENT, SITE_IMAGES } from "@/lib/site-content";

export const metadata: Metadata = {
  title: "About and visit",
  ...canonical("/about"),
  description: `Who we are at ${BRAND.name}, what we believe we are here for, and how to visit or get involved.`,
};

/** Only things this site can really do today. */
const INVOLVED = [
  {
    icon: BookOpenIcon,
    title: "Read a sermon",
    text: "Every published sermon is open to everyone. Search by word, topic or Bible passage.",
    href: "/sermons",
    action: "Browse sermons",
  },
  {
    icon: BookMarkedIcon,
    title: "Follow a reading plan",
    text: "Read through Scripture a day at a time, and keep private notes as you go.",
    href: "/plans",
    action: "See the plans",
  },
  {
    icon: MessagesSquareIcon,
    title: "Join the discussion",
    text: "Create an account to share what stood out to you under any sermon.",
    href: "/sign-up",
    action: "Create an account",
  },
  {
    icon: MegaphoneIcon,
    title: "Keep up with church news",
    text: "Announcements are posted here as soon as there is something to share.",
    href: "/announcements",
    action: "Read announcements",
  },
] as const;

const h2 =
  "font-serif text-3xl leading-tight font-medium tracking-tight text-balance sm:text-4xl";

function Statement({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="border-t-2 border-gold/60 pt-6">
      <h2 className="text-sm font-semibold tracking-wide text-gold-strong">
        {title}
      </h2>
      <div className="mt-3">{children}</div>
    </div>
  );
}

export default function AboutPage() {
  const { about, hero, values } = SITE_CONTENT;
  return (
    <PageMain width="wide" className="space-y-20 sm:space-y-28">
      <header className="grid items-center gap-8 lg:grid-cols-2 lg:gap-14">
        <div className="space-y-5">
          <h1 className="font-serif text-4xl leading-[1.1] font-medium tracking-tight text-balance sm:text-5xl lg:text-display">
            About {BRAND.name}
          </h1>
          <p className="max-w-xl text-lg leading-relaxed text-pretty text-muted-foreground">
            {about.intro}
          </p>
          <div className="flex flex-wrap gap-3 pt-2">
            <Button asChild size="lg">
              <a href="#visit">Plan a visit</a>
            </Button>
            <Button asChild size="lg" variant="outline">
              <a href="#get-involved">Get involved</a>
            </Button>
          </div>
        </div>
        <div className="relative aspect-[16/10] overflow-hidden rounded-xl bg-ivory-deep shadow-raised lg:aspect-[4/3]">
          <Image
            src={SITE_IMAGES.welcome}
            alt=""
            fill
            preload
            sizes="(min-width: 1152px) 520px, (min-width: 1024px) 45vw, 100vw"
            className="object-cover"
          />
        </div>
      </header>

      <section aria-label="Mission and vision" className="space-y-12">
        <div className="grid gap-10 md:grid-cols-2 md:gap-14">
          <Statement title="Our mission">
            <p className="font-serif text-2xl leading-snug text-pretty">
              {hero.mission}
            </p>
          </Statement>
          <Statement title="Our vision">
            {CHURCH_DETAILS.vision !== null ? (
              <p className="font-serif text-2xl leading-snug text-pretty">
                {CHURCH_DETAILS.vision}
              </p>
            ) : (
              <ToBeAnnounced>
                The church’s vision statement will be shared here.
              </ToBeAnnounced>
            )}
          </Statement>
        </div>
        <dl className="grid gap-x-10 gap-y-6 sm:grid-cols-2 lg:grid-cols-4">
          {values.map((value) => (
            <div key={value.key}>
              <dt className="font-semibold tracking-tight">{value.title}</dt>
              <dd className="mt-1 text-sm leading-relaxed text-muted-foreground">
                {value.text}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <section
        id="visit"
        aria-labelledby="visit-title"
        className="space-y-8 rounded-xl border bg-ivory p-5 sm:p-10"
      >
        <div className="max-w-2xl space-y-4">
          <h2 id="visit-title" className={h2}>
            Visiting for the first time
          </h2>
          {about.welcome.map((paragraph) => (
            <p
              key={paragraph}
              className="leading-relaxed text-pretty text-muted-foreground"
            >
              {paragraph}
            </p>
          ))}
        </div>
        <ChurchInfo />
      </section>

      <section
        id="get-involved"
        aria-labelledby="involved-title"
        className="space-y-8"
      >
        <h2 id="involved-title" className={h2}>
          Get involved
        </h2>
        <ul className="grid gap-x-10 border-b sm:grid-cols-2">
          {INVOLVED.map((item) => (
            <li key={item.href} className="flex gap-5 border-t py-7">
              <item.icon
                aria-hidden
                strokeWidth={1.4}
                className="size-8 shrink-0 text-gold-strong"
              />
              <div>
                <h3 className="font-semibold tracking-tight">{item.title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-pretty text-muted-foreground">
                  {item.text}
                </p>
                <MoreLink href={item.href} className="mt-1">
                  {item.action}
                </MoreLink>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </PageMain>
  );
}
