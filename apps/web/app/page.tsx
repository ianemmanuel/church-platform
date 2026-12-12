import Link from "next/link";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { AnnouncementList } from "@/components/announcement-list";
import { PlanCard } from "@/components/plan-card";
import { SermonCard } from "@/components/sermon-card";
import { listAnnouncements, listPlans, listSermons } from "@/lib/content";

function Section({
  id,
  title,
  href,
  more,
  children,
}: {
  id: string;
  title: string;
  href: string;
  more: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={id} className="text-xl font-semibold tracking-tight">
          {title}
        </h2>
        <Link href={href} className="text-sm underline underline-offset-4">
          {more}
        </Link>
      </div>
      {children}
    </section>
  );
}

const unavailable = (
  <p className="text-sm text-muted-foreground">
    This could not be loaded just now.
  </p>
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
  const latest = sermons?.items[0];

  return (
    <main className="mx-auto max-w-3xl space-y-12 px-6 py-12">
      <header className="space-y-2">
        <h1 className="text-4xl font-semibold tracking-tight text-balance">
          Church Platform
        </h1>
        <p className="text-lg text-muted-foreground">
          Bible-based sermons, reading plans and church news.
        </p>
      </header>

      {announcements !== null && announcements.items.length > 0 && (
        <Section
          id="announcements"
          title="Announcements"
          href="/announcements"
          more="All announcements"
        >
          <AnnouncementList items={announcements.items} />
        </Section>
      )}

      <Section
        id="latest"
        title="Latest sermon"
        href="/sermons"
        more="All sermons"
      >
        {sermons === null ? (
          unavailable
        ) : latest ? (
          <ul>
            <SermonCard sermon={latest} />
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No sermons yet.</p>
        )}
      </Section>

      <Section id="plans" title="Reading plans" href="/plans" more="All plans">
        {plans === null ? (
          unavailable
        ) : plans.items.length === 0 ? (
          <p className="text-sm text-muted-foreground">No reading plans yet.</p>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2">
            {plans.items.map((plan) => (
              <PlanCard key={plan.slug} plan={plan} />
            ))}
          </ul>
        )}
      </Section>
    </main>
  );
}
