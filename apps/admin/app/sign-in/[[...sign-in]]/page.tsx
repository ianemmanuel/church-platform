import { SignIn } from "@clerk/nextjs";
import { Suspense } from "react";

export const metadata = { title: "Sign in" };

/**
 * Privileged sign-in. There is deliberately no sign-up route: privileged
 * accounts are created by invitation or in the Clerk dashboard only, and the
 * instance runs in "Invite-only" (restricted) sign-up mode.
 */
export default function SignInPage() {
  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <Suspense>
        <SignIn withSignUp={false} />
      </Suspense>
    </main>
  );
}
