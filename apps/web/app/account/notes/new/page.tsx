import { auth } from "@clerk/nextjs/server";
import { NewNote } from "@/components/note-new";
import { NotePrivacy } from "@/components/note-privacy";
import { getPlan, getSermon } from "@/lib/content";

export const metadata = { title: "New note" };

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export default async function NewNotePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await auth.protect();
  const raw = await searchParams;
  const slug = (key: string) => {
    const value = raw[key];
    return typeof value === "string" && SLUG.test(value) ? value : null;
  };
  const sermonSlug = slug("sermon");
  const planSlug = slug("plan");
  const day = Number(raw["day"]);
  // Titles of public content only. A plan that is no longer listed still
  // links: the API decides what this member may link.
  const [sermon, plan] = await Promise.all([
    sermonSlug ? getSermon(sermonSlug).catch(() => null) : null,
    planSlug ? getPlan(planSlug).catch(() => null) : null,
  ]);

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
      <h1 className="text-3xl font-semibold tracking-tight">New note</h1>
      <NotePrivacy />
      <NewNote
        context={{
          ...(sermonSlug
            ? {
                sermon: {
                  slug: sermonSlug,
                  title: sermon?.title ?? sermonSlug,
                },
              }
            : {}),
          ...(planSlug
            ? {
                plan: {
                  slug: planSlug,
                  title: plan?.title ?? planSlug,
                  day: Number.isInteger(day) && day >= 1 ? day : null,
                },
              }
            : {}),
        }}
      />
    </main>
  );
}
