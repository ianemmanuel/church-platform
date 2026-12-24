import { BackLink } from "@repo/ui/components/links";
import { auth } from "@clerk/nextjs/server";
import { notFound } from "next/navigation";
import { NotePrivacy } from "@/components/note-privacy";
import { NoteView } from "@/components/note-view";
import { PageMain } from "@/components/page";

export const metadata = { title: "Your note" };

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export default async function NotePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await auth.protect();
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  return (
    <PageMain className="space-y-8">
      <BackLink href="/account/notes">All notes</BackLink>
      <NoteView id={id} />
      <NotePrivacy />
    </PageMain>
  );
}
