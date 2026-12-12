import { auth } from "@clerk/nextjs/server";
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
    <main className="mx-auto max-w-3xl px-6 py-12">
      <PlanReader slug={encodeURIComponent(slug)} />
    </main>
  );
}
