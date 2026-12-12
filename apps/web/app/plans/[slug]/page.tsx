import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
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
  return { title: plan.title, description: plan.description };
}

export default async function PlanPage({ params }: { params: Params }) {
  const plan = await getPlan((await params).slug);
  if (plan === null) notFound();

  return (
    <main className="mx-auto max-w-3xl space-y-8 px-6 py-12">
      <nav aria-label="Breadcrumb" className="text-sm">
        <Link href="/plans" className="underline underline-offset-4">
          ← All reading plans
        </Link>
      </nav>
      <header className="space-y-3">
        <h1 className="text-4xl font-semibold tracking-tight text-balance">
          {plan.title}
        </h1>
        <p className="text-muted-foreground">{planSize(plan)}</p>
        <p className="text-lg leading-relaxed whitespace-pre-line">
          {plan.description}
        </p>
      </header>
      <PlanStart slug={plan.slug} />
      <section aria-labelledby="days" className="space-y-2">
        <h2 id="days" className="text-lg font-semibold">
          The readings
        </h2>
        <ol className="divide-y rounded-xl border">
          {plan.days.map((day) => (
            <li key={day.number} className="space-y-2 p-4">
              <h3 className="text-sm font-medium text-muted-foreground">
                {dayHeading(day)}
              </h3>
              <PlanDayBody day={day} />
            </li>
          ))}
        </ol>
      </section>
    </main>
  );
}
