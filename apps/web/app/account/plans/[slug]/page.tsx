import { BackLink } from "@repo/ui/components/links";
import { auth } from "@clerk/nextjs/server";
import { PageMain } from "@/components/page";
import { PlanReader } from "@/components/plan-reader";

export const metadata = { title: "Your reading plan" };

export default async function MemberPlanPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  await auth.protect();
  const { slug } = await params;
  return (
    <PageMain className="space-y-6">
      <BackLink href="/account">Your account</BackLink>
      <PlanReader slug={encodeURIComponent(slug)} />
    </PageMain>
  );
}
