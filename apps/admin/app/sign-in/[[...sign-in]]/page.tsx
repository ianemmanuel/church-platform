import { SignIn } from "@clerk/nextjs";
import { Suspense } from "react";
import { SignedOutPage } from "@/components/signed-out-page";
import { invitedOnly } from "@/lib/clerk-appearance";

export const metadata = { title: "Sign in" };

/**
 * Privileged sign-in. There is deliberately no sign-up route: privileged
 * accounts are created by invitation or in the Clerk dashboard only. What
 * enforces that is the instance's "Invite-only" (restricted) sign-up mode,
 * a dashboard setting that no code here can turn on.
 */
export default function SignInPage() {
  return (
    <SignedOutPage>
      <div className="space-y-5">
        <Suspense>
          <SignIn withSignUp={false} appearance={invitedOnly} />
        </Suspense>
        <p className="mx-auto max-w-sm text-center text-sm leading-relaxed text-muted-foreground">
          Accounts here are by invitation only. If you were invited, open the
          link in your invitation email first.
        </p>
      </div>
    </SignedOutPage>
  );
}
