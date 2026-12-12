import { auth } from "@clerk/nextjs/server";
import Link from "next/link";
import { buttonClass } from "@/components/member-state";
import { NoteList } from "@/components/note-list";
import { NotePrivacy } from "@/components/note-privacy";

export const metadata = { title: "Your notes" };

export default async function NotesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await auth.protect();
  const raw = await searchParams;
  const one = (key: string) =>
    typeof raw[key] === "string" ? raw[key].slice(0, 100) : "";

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">Your notes</h1>
        <Link href="/account/notes/new" className={buttonClass}>
          New note
        </Link>
      </div>
      <NotePrivacy />
      <NoteList initial={{ sermon: one("sermon"), plan: one("plan") }} />
    </main>
  );
}
