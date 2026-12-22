import { Button } from "@repo/ui/components/button";
import { BookMarkedIcon } from "lucide-react";
import Link from "next/link";
import { EmptyState, PageMain, Pager, PageTitle } from "@/components/page";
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
    <PageMain width="wide" className="space-y-10">
      <PageTitle
        title="Reading plans"
        intro="Read through Scripture one day at a time, at your own pace. There are no due dates."
      />
      {list.total === 0 && (
        <EmptyState icon={<BookMarkedIcon />} title="No reading plans yet">
          Plans will appear here as soon as they are published.
        </EmptyState>
      )}
      {list.total > 0 && list.items.length === 0 && (
        <EmptyState
          icon={<BookMarkedIcon />}
          title="There is nothing on this page"
          action={
            <Button asChild variant="outline">
              <Link href="/plans">Go to the first page</Link>
            </Button>
          }
        />
      )}
      {list.items.length > 0 && (
        <ul className="grid gap-5 md:grid-cols-2">
          {list.items.map((plan) => (
            <PlanCard key={plan.slug} plan={plan} />
          ))}
        </ul>
      )}
      <Pager
        page={page}
        pages={pages}
        href={(target) => `/plans?page=${target}`}
      />
    </PageMain>
  );
}
