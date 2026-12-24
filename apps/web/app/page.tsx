import { Button } from "@repo/ui/components/button";
import { cn } from "@repo/ui/lib/utils";
import { EmptyState } from "@repo/ui/components/empty-state";
import { MoreLink } from "@repo/ui/components/links";
import {
  BookOpenIcon,
  HeartIcon,
  LibraryIcon,
  SproutIcon,
  UsersRoundIcon,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { AnnouncementList } from "@/components/announcement-list";
import { ChurchInfo } from "@/components/church-info";
import { PlanCard } from "@/components/plan-card";
import { Reveal } from "@/components/reveal";
import { SermonGrid } from "@/components/sermon-card";
import { listAnnouncements, listPlans, listSermons } from "@/lib/content";
import { SITE_CONTENT, SITE_IMAGES } from "@/lib/site-content";

const VALUE_ICONS = {
  bible: BookOpenIcon,
  community: UsersRoundIcon,
  grace: HeartIcon,
  purpose: SproutIcon,
} as const;

function Section({
  id,
  title,
  href,
  more,
  children,
}: {
  id: string;
  title: string;
  href?: string;
  more?: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id}>
      <Reveal>
        <div className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-1 sm:mb-8">
          <h2
            id={id}
            className="font-serif text-3xl leading-tight font-medium tracking-tight sm:text-4xl"
          >
            {title}
          </h2>
          {href !== undefined && <MoreLink href={href}>{more}</MoreLink>}
        </div>
        {children}
      </Reveal>
    </section>
  );
}

function Hero() {
  const { hero } = SITE_CONTENT;
  const rise = (step: number) => ({ animationDelay: `${step * 110}ms` });
  return (
    // Starts under the sticky header, which is transparent here.
    <section className="relative isolate -mt-[4.5625rem] overflow-hidden bg-ivory-deep">
      <Image
        src={SITE_IMAGES.hero}
        alt=""
        fill
        preload
        fetchPriority="high"
        sizes="100vw"
        className="-z-20 animate-slow-zoom object-cover object-[35%_62%]"
      />
      {/* Keep text readable over any photograph: shade above, glow behind. */}
      <div className="absolute inset-x-0 top-0 -z-10 h-44 bg-photo-header" />
      <div className="absolute top-[14%] left-1/2 -z-10 h-[78%] w-[max(46rem,82%)] -translate-x-1/2 bg-photo-glow" />

      <div className="mx-auto flex min-h-[38rem] max-w-3xl flex-col items-center justify-center px-5 pt-32 pb-40 text-center sm:min-h-[46rem] sm:pb-52 lg:min-h-[48rem]">
        <p
          className="animate-rise text-xs font-semibold tracking-[0.16em] uppercase"
          style={rise(0)}
        >
          {hero.motto}
        </p>
        <h1
          className="mt-5 animate-rise font-serif text-display-sm font-medium tracking-[-0.025em] text-balance sm:text-6xl lg:text-7xl"
          style={rise(1)}
        >
          {hero.headline.before}{" "}
          <em className="font-normal">{hero.headline.italic}</em>{" "}
          {hero.headline.after}
        </h1>
        <p
          className="mt-6 max-w-lg animate-rise text-base leading-relaxed font-medium text-pretty sm:text-lg"
          style={rise(2)}
        >
          {hero.mission}
        </p>
        <div
          className="mt-8 flex w-56 animate-rise flex-col justify-center gap-3 sm:w-auto sm:flex-row"
          style={rise(3)}
        >
          <Button asChild size="lg">
            <Link href={hero.primary.href}>{hero.primary.label}</Link>
          </Button>
          <Button
            asChild
            size="lg"
            variant="outline"
            className="border-primary/35 bg-ivory/80 hover:bg-ivory"
          >
            <Link href={hero.secondary.href}>{hero.secondary.label}</Link>
          </Button>
        </div>
      </div>
    </section>
  );
}

function Values() {
  return (
    <section aria-label="What we value" className="relative px-5 sm:px-8">
      <ul className="mx-auto -mt-24 grid max-w-5xl animate-rise grid-cols-2 gap-x-4 gap-y-8 rounded-xl border bg-ivory px-5 py-8 shadow-raised [animation-delay:480ms] sm:px-8 sm:py-10 lg:-mt-28 lg:grid-cols-4 lg:gap-6">
        {SITE_CONTENT.values.map((value) => {
          const Icon = VALUE_ICONS[value.key];
          return (
            <li key={value.key} className="text-center">
              <Icon
                aria-hidden
                strokeWidth={1.4}
                className="mx-auto size-9 text-gold"
              />
              <h2 className="mt-3.5 font-semibold tracking-tight">
                {value.title}
              </h2>
              <p className="mx-auto mt-1.5 max-w-[13rem] text-sm leading-relaxed text-balance text-muted-foreground">
                {value.text}
              </p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function PlansBanner() {
  const { plans } = SITE_CONTENT;
  return (
    <section aria-labelledby="journey">
      <Reveal className="group grid overflow-hidden rounded-xl border bg-ivory shadow-resting md:grid-cols-2">
        <div className="relative aspect-[16/10] overflow-hidden md:aspect-auto md:min-h-88">
          <Image
            src={SITE_IMAGES.openBible}
            alt=""
            fill
            sizes="(min-width: 1152px) 544px, (min-width: 768px) 50vw, 100vw"
            className="object-cover transition-transform duration-(--duration-reveal) ease-calm group-hover:scale-[1.03]"
          />
        </div>
        <div className="flex flex-col items-start justify-center px-6 py-9 sm:px-10 lg:px-14">
          <h2
            id="journey"
            className="font-serif text-3xl leading-tight font-medium tracking-tight text-balance sm:text-4xl"
          >
            {plans.title}
          </h2>
          <p className="mt-3.5 max-w-md leading-relaxed text-pretty text-muted-foreground">
            {plans.text}
          </p>
          <Button asChild size="lg" className="mt-7">
            <Link href="/plans">{plans.action}</Link>
          </Button>
        </div>
      </Reveal>
    </section>
  );
}

/** Who, when and where: real details once supplied, an honest gap until then. */
function Visit() {
  const { visit } = SITE_CONTENT;
  return (
    <section aria-labelledby="visit">
      <Reveal className="space-y-8 border-t pt-14 sm:pt-20">
        <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-6">
          <div className="max-w-2xl space-y-3.5">
            <h2
              id="visit"
              className="font-serif text-3xl leading-tight font-medium tracking-tight text-balance sm:text-4xl"
            >
              {visit.title}
            </h2>
            <p className="leading-relaxed text-pretty text-muted-foreground sm:text-lg">
              {visit.text}
            </p>
          </div>
          <Button asChild size="lg" variant="outline">
            <Link href="/about#visit">{visit.action}</Link>
          </Button>
        </div>
        <ChurchInfo />
      </Reveal>
    </section>
  );
}

const unavailable = (what: string) => (
  <EmptyState
    framed
    icon={<LibraryIcon />}
    title={`${what} could not be loaded`}
  >
    Please try again in a moment.
  </EmptyState>
);

export default async function HomePage() {
  // Rendered per request (the reads themselves are cached for a minute), so
  // a build never freezes an empty or unavailable home page.
  await connection();
  // Each part stands alone: one failing does not take down the others.
  const [sermons, announcements, plans] = await Promise.all([
    listSermons({ page: 1, sort: "newest" }).catch(() => null),
    listAnnouncements(1, 3).catch(() => null),
    listPlans(1, 2).catch(() => null),
  ]);

  return (
    <main id="content">
      <Hero />
      <Values />
      <div className="mx-auto max-w-6xl space-y-20 px-5 pt-16 sm:space-y-28 sm:px-8 sm:pt-24">
        <Section
          id="latest"
          title="Recent sermons"
          href="/sermons"
          more="View all sermons"
        >
          {sermons === null ? (
            unavailable("Sermons")
          ) : sermons.items.length > 0 ? (
            <SermonGrid
              sermons={sermons.items.slice(0, 4)}
              heading="h3"
              columns={4}
            />
          ) : (
            <EmptyState framed icon={<BookOpenIcon />} title="No sermons yet">
              New sermons will appear here as soon as they are published.
            </EmptyState>
          )}
        </Section>

        <div className="space-y-6">
          <PlansBanner />
          {plans !== null && plans.items.length > 0 && (
            <Reveal>
              <ul
                className={cn(
                  "grid gap-5",
                  plans.items.length > 1 && "md:grid-cols-2",
                )}
              >
                {plans.items.map((plan) => (
                  <PlanCard key={plan.slug} plan={plan} heading="h3" />
                ))}
              </ul>
            </Reveal>
          )}
        </div>

        {announcements !== null && announcements.items.length > 0 && (
          <Section
            id="announcements"
            title="Announcements"
            href="/announcements"
            more="View all announcements"
          >
            <AnnouncementList items={announcements.items} heading="h3" />
          </Section>
        )}

        <Visit />
      </div>
    </main>
  );
}
