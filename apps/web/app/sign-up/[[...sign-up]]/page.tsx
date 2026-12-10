import { SignUp } from "@clerk/nextjs";
import { Suspense } from "react";

export const metadata = { title: "Create an account" };

export default function SignUpPage() {
  return (
    <main className="flex min-h-[calc(100dvh-4rem)] items-center justify-center p-6">
      <Suspense>
        <SignUp />
      </Suspense>
    </main>
  );
}
