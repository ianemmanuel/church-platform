import { auth } from "@clerk/nextjs/server";
import type { SermonOptionsResponse } from "@repo/types";
import { Page, Unavailable } from "@/components/admin-ui";
import { PlanEditor } from "@/components/plan-editor";
import { loadAdmin } from "@/lib/admin-data";

export default async function NewPlanPage() {
  await auth.protect();
  const sermons = await loadAdmin<SermonOptionsResponse>(
    "/v1/admin/plans/sermon-options",
  );
  return (
    <Page
      title="New reading plan"
      back={{ href: "/plans", label: "All reading plans" }}
      intro="Start a draft. Nothing is public until it is published."
    >
      {sermons.ok ? (
        <PlanEditor initial={null} sermons={sermons.data.items} />
      ) : (
        <Unavailable status={sermons.status} code={sermons.code} />
      )}
    </Page>
  );
}
