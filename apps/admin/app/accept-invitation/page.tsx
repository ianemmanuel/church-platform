import { SignIn, SignOutButton, SignUp } from "@clerk/nextjs";
import { auth } from "@clerk/nextjs/server";
import { Button } from "@repo/ui/components/button";
import { linkClass } from "@repo/ui/components/links";
import type { Metadata } from "next";
import Link from "next/link";
import { SignedOutPage } from "@/components/signed-out-page";
import { invitedOnly } from "@/lib/clerk-appearance";
import { invitationView } from "@/lib/invitation-ticket";

export const metadata: Metadata = {
  title: "Accept invitation",
  // The URL carries the invitation ticket: never send it as a referrer.
  referrer: "no-referrer",
};

/**
 * Invitation acceptance for the PRIVILEGED Clerk application. Public by
 * necessity (the invitee has no account yet); it grants nothing itself.
 * Clerk's prebuilt components consume `__clerk_ticket` from the URL; the
 * instance stays invite-only, so without a valid ticket no account can be
 * created here. What an accepted invitation means (Pastor, Contributor) is
 * decided by the API from its own records, never by this page.
 */
export default async function AcceptInvitationPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { userId } = await auth();
  const view = invitationView({
    searchParams: await searchParams,
    signedIn: userId !== null,
  });

  return (
    <SignedOutPage>
      {view === "sign-up" && (
        <SignUp routing="hash" signInUrl="/sign-in" forceRedirectUrl="/" />
      )}
      {view === "sign-in" && (
        <SignIn
          routing="hash"
          withSignUp={false}
          forceRedirectUrl="/"
          appearance={invitedOnly}
        />
      )}
      {view === "already-accepted" && (
        <Message title="Invitation already accepted">
          This invitation has been used.{" "}
          <Link href="/sign-in" className={linkClass}>
            Sign in
          </Link>{" "}
          to continue.
        </Message>
      )}
      {view === "already-signed-in" && (
        <Message title="You are already signed in">
          An invitation can only be accepted while signed out. Sign out, then
          open the link from the invitation email again, or{" "}
          <Link href="/" className={linkClass}>
            continue to administration
          </Link>
          .
          <div className="mt-4">
            <SignOutButton redirectUrl="/accept-invitation">
              <Button type="button" variant="outline">
                Sign out
              </Button>
            </SignOutButton>
          </div>
        </Message>
      )}
      {view === "no-invitation" && (
        <Message title="No invitation found">
          This page only works from an invitation email. If your link has
          expired or was revoked, ask the administrator for a new invitation.
          Already have an account?{" "}
          <Link href="/sign-in" className={linkClass}>
            Sign in
          </Link>
          .
        </Message>
      )}
    </SignedOutPage>
  );
}

function Message({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="max-w-md rounded-xl border bg-card p-7 text-sm leading-relaxed shadow-raised">
      <h1 className="mb-2 text-xl font-semibold tracking-tight">{title}</h1>
      <div className="text-muted-foreground">{children}</div>
    </section>
  );
}
