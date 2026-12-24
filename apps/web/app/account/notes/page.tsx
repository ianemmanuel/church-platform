import { auth } from "@clerk/nextjs/server";
import { Button } from "@repo/ui/components/button";
import { PlusIcon } from "lucide-react";
import Link from "next/link";
import { NoteList } from "@/components/note-list";
import { NotePrivacy } from "@/components/note-privacy";
import { PageMain, PageTitle } from "@/components/page";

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
    <PageMain className="space-y-8">
      <PageTitle
        title="Your notes"
        action={
          <Button asChild>
            <Link href="/account/notes/new">
              <PlusIcon aria-hidden />
              New note
            </Link>
          </Button>
        }
      />
      <NoteList initial={{ sermon: one("sermon"), plan: one("plan") }} />
      <NotePrivacy />
    </PageMain>
  );
}
