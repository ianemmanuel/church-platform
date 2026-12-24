import { SignIn } from "@clerk/nextjs";
import { Suspense } from "react";

export const metadata = { title: "Sign in" };

export default function SignInPage() {
  return (
    <main
      id="content"
      className="-mb-20 flex min-h-[70vh] items-center justify-center bg-ivory px-5 py-14 sm:-mb-28"
    >
      <Suspense>
        <SignIn />
      </Suspense>
    </main>
  );
}
