import Link from "next/link";
import { PlanCard } from "@/components/plan-card";
import { listPlans } from "@/lib/content";
import { parsePage } from "@/lib/search-params";

export const metadata = {
  title: "Reading plans",
  description: "Bible reading plans, one day at a time.",
};

export default async function PlansPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const page = parsePage((await searchParams)["page"]);
  const list = await listPlans(page);
  const pages = Math.max(1, Math.ceil(list.total / list.pageSize));

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
      <header className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">Reading plans</h1>
        <p className="text-muted-foreground">
          Read through Scripture one day at a time, at your own pace. There are
          no due dates.
        </p>
      </header>
      {list.total === 0 && <p>There are no reading plans yet.</p>}
      {list.total > 0 && list.items.length === 0 && (
        <p>
          There is nothing on this page.{" "}
          <Link href="/plans" className="underline underline-offset-4">
            Go to the first page
          </Link>
        </p>
      )}
      <ul className="grid gap-4 sm:grid-cols-2">
        {list.items.map((plan) => (
          <PlanCard key={plan.slug} plan={plan} />
        ))}
      </ul>
      {pages > 1 && page <= pages && (
        <nav
          aria-label="Pagination"
          className="flex justify-between text-sm underline-offset-4"
        >
          {page > 1 ? (
            <Link href={`/plans?page=${page - 1}`} className="underline">
              ← Previous
            </Link>
          ) : (
            <span />
          )}
          {page < pages && (
            <Link href={`/plans?page=${page + 1}`} className="underline">
              Next →
            </Link>
          )}
        </nav>
      )}
    </main>
  );
}
