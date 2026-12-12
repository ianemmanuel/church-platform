import { SignOutButton } from "@clerk/nextjs";
import { auth } from "@clerk/nextjs/server";
import { ContinueReading } from "@/components/continue-reading";
import { DisplayName } from "@/components/display-name";
import { secondaryButtonClass } from "@/components/member-state";
import { RecentNotes } from "@/components/recent-notes";

export const metadata = { title: "Your account" };

/** The signed-in member's home. Data is loaded in the browser, never cached. */
export default async function AccountPage() {
  await auth.protect();

  return (
    <main className="mx-auto max-w-3xl space-y-10 px-6 py-12">
      <h1 className="text-3xl font-semibold tracking-tight">Your account</h1>
      <section aria-labelledby="reading" className="space-y-3">
        <h2 id="reading" className="text-lg font-semibold">
          Continue reading
        </h2>
        <ContinueReading />
      </section>
      <section aria-labelledby="notes" className="space-y-3">
        <h2 id="notes" className="text-lg font-semibold">
          Recent notes
        </h2>
        <RecentNotes />
      </section>
      <section aria-labelledby="name" className="space-y-3">
        <h2 id="name" className="text-lg font-semibold">
          Your name
        </h2>
        <DisplayName />
      </section>
      <SignOutButton>
        <button type="button" className={secondaryButtonClass}>
          Sign out
        </button>
      </SignOutButton>
    </main>
  );
}
