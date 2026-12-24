import { auth } from "@clerk/nextjs/server";
import type { AdminPlanListResponse } from "@repo/types";
import { Button } from "@repo/ui/components/button";
import { EmptyState } from "@repo/ui/components/empty-state";
import { Pager } from "@repo/ui/components/pager";
import { ChevronRightIcon, BookMarkedIcon, PlusIcon } from "lucide-react";
import Link from "next/link";
import { Card, Page, Unavailable } from "@/components/admin-ui";
import { StatusBadge } from "@/components/status-badge";
import { loadAdmin } from "@/lib/admin-data";
import { ago } from "@/lib/format";

const PAGE_SIZE = 20;

export default async function PlansPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await auth.protect();
  const raw = (await searchParams)["page"];
  const page = Math.max(
    Number.parseInt(typeof raw === "string" ? raw : "1", 10) || 1,
    1,
  );
  const list = await loadAdmin<AdminPlanListResponse>(
    `/v1/admin/plans?page=${page}&pageSize=${PAGE_SIZE}`,
  );
  if (!list.ok) {
    return (
      <Page title="Reading plans">
        <Unavailable status={list.status} code={list.code} />
      </Page>
    );
  }
  const pages = Math.max(1, Math.ceil(list.data.total / PAGE_SIZE));

  return (
    <Page
      title="Reading plans"
      intro="Days of Scripture readings. Only published plans appear on the public site."
      action={
        <Button asChild>
          <Link href="/plans/new">
            <PlusIcon aria-hidden />
            New plan
          </Link>
        </Button>
      }
    >
      <Card title="All reading plans">
        {list.data.items.length === 0 ? (
          <EmptyState icon={<BookMarkedIcon />} title="No reading plans yet">
            Start with a title and add the first day of readings.
          </EmptyState>
        ) : (
          <ul className="-my-2 divide-y">
            {list.data.items.map((item) => (
              <li
                key={item.id}
                className="group relative flex flex-wrap items-center gap-x-4 gap-y-2 py-4"
              >
                <div className="min-w-0 flex-1 basis-64">
                  <Link
                    href={`/plans/${item.id}`}
                    prefetch={false}
                    className="font-medium outline-none group-hover:text-link after:absolute after:inset-0 after:rounded-md focus-visible:after:ring-[3px] focus-visible:after:ring-ring"
                  >
                    {item.title}
                  </Link>
                  <p className="mt-0.5 text-sm text-muted-foreground">
                    {item.dayCount} {item.dayCount === 1 ? "day" : "days"},
                    updated {ago(item.updatedAt)}
                  </p>
                </div>
                <StatusBadge status={item.status} />
                <ChevronRightIcon
                  aria-hidden
                  className="hidden size-4 text-muted-foreground sm:block"
                />
              </li>
            ))}
          </ul>
        )}
        <Pager
          page={page}
          pages={pages}
          href={(target) => `/plans?page=${target}`}
        />
      </Card>
    </Page>
  );
}
