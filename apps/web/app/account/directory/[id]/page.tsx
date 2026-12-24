import { auth } from "@clerk/nextjs/server";
import { BackLink } from "@repo/ui/components/links";
import { notFound } from "next/navigation";
import { DirectoryEntryView } from "@/components/directory-entry";
import { PageMain } from "@/components/page";

export const metadata = {
  title: "Directory listing",
  robots: { index: false },
};

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export default async function DirectoryEntryPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await auth.protect();
  const { id } = await params;
  if (!UUID.test(id)) notFound();

  return (
    <PageMain className="space-y-8">
      <BackLink href="/account/directory">Member directory</BackLink>
      <DirectoryEntryView id={id} />
    </PageMain>
  );
}
