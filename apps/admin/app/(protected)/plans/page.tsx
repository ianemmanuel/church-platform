import { auth } from "@clerk/nextjs/server";
import type { AdminPlanListResponse } from "@repo/types";
import Link from "next/link";
import {
  Badge,
  buttonClass,
  Card,
  Page,
  secondaryButtonClass,
  Unavailable,
} from "@/components/admin-ui";
import { loadAdmin } from "@/lib/admin-data";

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
      intro="Numbered days of Scripture readings. Only published plans are listed publicly."
    >
      <Card title="All plans">
        <Link href="/plans/new" className={`${buttonClass} inline-block`}>
          New plan
        </Link>
        {list.data.items.length === 0 ? (
          <p className="text-sm text-muted-foreground">No reading plans yet.</p>
        ) : (
          <ul className="divide-y">
            {list.data.items.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-center gap-3 py-3"
              >
                <div className="min-w-0 flex-1">
                  <Link
                    href={`/plans/${item.id}`}
                    className="font-medium underline-offset-4 hover:underline"
                  >
                    {item.title}
                  </Link>
                  <p className="text-xs text-muted-foreground">
                    {item.dayCount} {item.dayCount === 1 ? "day" : "days"}
                  </p>
                </div>
                <Badge>{item.status.toLowerCase()}</Badge>
              </li>
            ))}
          </ul>
        )}
        {pages > 1 && (
          <nav aria-label="Pagination" className="flex gap-3 text-sm">
            {page > 1 && (
              <Link
                href={`/plans?page=${page - 1}`}
                className={secondaryButtonClass}
              >
                Previous
              </Link>
            )}
            {page < pages && (
              <Link
                href={`/plans?page=${page + 1}`}
                className={secondaryButtonClass}
              >
                Next
              </Link>
            )}
          </nav>
        )}
      </Card>
    </Page>
  );
}
