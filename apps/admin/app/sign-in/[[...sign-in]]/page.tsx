import { SignIn } from "@clerk/nextjs";
import { Suspense } from "react";
import { SignedOutPage } from "@/components/signed-out-page";

export const metadata = { title: "Sign in" };

/**
 * Privileged sign-in. There is deliberately no sign-up route: privileged
 * accounts are created by invitation or in the Clerk dashboard only, and the
 * instance runs in "Invite-only" (restricted) sign-up mode.
 */
export default function SignInPage() {
  return (
    <SignedOutPage>
      <Suspense>
        <SignIn withSignUp={false} />
      </Suspense>
    </SignedOutPage>
  );
}
