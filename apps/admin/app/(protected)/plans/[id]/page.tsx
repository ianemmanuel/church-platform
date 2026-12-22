import { auth } from "@clerk/nextjs/server";
import type { AdminPlanDetail, SermonOptionsResponse } from "@repo/types";
import { notFound } from "next/navigation";
import { Page, Unavailable } from "@/components/admin-ui";
import { PlanEditor } from "@/components/plan-editor";
import { StatusBadge } from "@/components/status-badge";
import { loadAdmin } from "@/lib/admin-data";

export default async function EditPlanPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await auth.protect();
  const id = encodeURIComponent((await params).id);
  const [plan, sermons] = await Promise.all([
    loadAdmin<AdminPlanDetail>(`/v1/admin/plans/${id}`),
    loadAdmin<SermonOptionsResponse>("/v1/admin/plans/sermon-options"),
  ]);
  if (!plan.ok && plan.status === 404) notFound();
  const failure = !plan.ok ? plan : !sermons.ok ? sermons : null;

  return (
    <Page
      title={plan.ok ? plan.data.title : "Reading plan"}
      back={{ href: "/plans", label: "All reading plans" }}
      badge={plan.ok && <StatusBadge status={plan.data.status} />}
    >
      {failure !== null ? (
        <Unavailable status={failure.status} code={failure.code} />
      ) : (
        plan.ok &&
        sermons.ok && (
          <PlanEditor initial={plan.data} sermons={sermons.data.items} />
        )
      )}
    </Page>
  );
}
