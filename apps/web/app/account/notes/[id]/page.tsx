import { auth } from "@clerk/nextjs/server";
import Link from "next/link";
import { notFound } from "next/navigation";
import { NotePrivacy } from "@/components/note-privacy";
import { NoteView } from "@/components/note-view";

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
    <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
      <Link href="/account/notes" className="text-sm underline">
        ← All notes
      </Link>
      <NoteView id={id} />
      <NotePrivacy />
    </main>
  );
}
