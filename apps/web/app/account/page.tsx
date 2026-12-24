import { SignOutButton } from "@clerk/nextjs";
import { auth } from "@clerk/nextjs/server";
import { Button } from "@repo/ui/components/button";
import { ContinueReading } from "@/components/continue-reading";
import { DisplayName } from "@/components/display-name";
import { PageMain, PageTitle } from "@/components/page";
import { RecentNotes } from "@/components/recent-notes";

export const metadata = {
  title: "Your account",
  robots: { index: false },
};

const heading = "font-serif text-2xl font-medium tracking-tight sm:text-3xl";

/** The signed-in member's home. Data is loaded in the browser, never cached. */
export default async function AccountPage() {
  await auth.protect();

  return (
    <PageMain className="space-y-14">
      <PageTitle
        title="Your account"
        intro="Pick up where you left off."
        action={
          <SignOutButton>
            <Button type="button" variant="outline">
              Sign out
            </Button>
          </SignOutButton>
        }
      />
      <section aria-labelledby="reading" className="space-y-5">
        <h2 id="reading" className={heading}>
          Continue reading
        </h2>
        <ContinueReading />
      </section>
      <section aria-labelledby="notes" className="space-y-5">
        <h2 id="notes" className={heading}>
          Recent notes
        </h2>
        <RecentNotes />
      </section>
      <section aria-labelledby="name" className="space-y-5">
        <h2 id="name" className={heading}>
          Your name
        </h2>
        <DisplayName />
      </section>
    </PageMain>
  );
}
