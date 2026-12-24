import { canonical } from "@/lib/seo";
import { BackLink } from "@repo/ui/components/links";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageMain } from "@/components/page";
import { planSize } from "@/components/plan-card";
import { dayHeading, PlanDayBody } from "@/components/plan-day";
import { PlanStart } from "@/components/plan-start";
import { getPlan } from "@/lib/content";

type Params = Promise<{ slug: string }>;

export async function generateMetadata({
  params,
}: {
  params: Params;
}): Promise<Metadata> {
  const plan = await getPlan((await params).slug).catch(() => null);
  if (plan === null) return { title: "Reading plan" };
  return {
    title: plan.title,
    description: plan.description,
    ...canonical(`/plans/${plan.slug}`),
  };
}

export default async function PlanPage({ params }: { params: Params }) {
  const plan = await getPlan((await params).slug);
  if (plan === null) notFound();

  return (
    <PageMain>
      <nav aria-label="Breadcrumb">
        <BackLink href="/plans">All reading plans</BackLink>
      </nav>
      <header className="mt-6 rounded-xl border bg-ivory p-6 sm:p-10">
        <p className="font-medium text-gold-strong">{planSize(plan)}</p>
        <h1 className="mt-2 font-serif text-4xl leading-[1.1] font-medium tracking-tight text-balance sm:text-5xl">
          {plan.title}
        </h1>
        <p className="mt-4 mb-7 text-lg leading-relaxed text-pretty whitespace-pre-line text-muted-foreground">
          {plan.description}
        </p>
        <PlanStart slug={plan.slug} />
      </header>
      <section aria-labelledby="days" className="mt-14">
        <h2
          id="days"
          className="font-serif text-3xl font-medium tracking-tight"
        >
          The readings
        </h2>
        <ol className="mt-6">
          {plan.days.map((day) => (
            <li
              key={day.number}
              className="relative grid grid-cols-[2.75rem_1fr] gap-4 pb-9 before:absolute before:top-12 before:bottom-1 before:left-[1.34rem] before:w-px before:bg-border-strong last:pb-0 last:before:hidden sm:gap-6"
            >
              <span
                aria-hidden
                className="flex size-11 items-center justify-center rounded-full border border-border-strong bg-ivory font-semibold tabular-nums"
              >
                {day.number}
              </span>
              <div className="space-y-2 pt-2.5">
                <h3 className="font-semibold">{dayHeading(day)}</h3>
                <PlanDayBody day={day} />
              </div>
            </li>
          ))}
        </ol>
      </section>
    </PageMain>
  );
}
