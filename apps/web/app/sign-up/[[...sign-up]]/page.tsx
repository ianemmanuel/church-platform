import { SignUp } from "@clerk/nextjs";
import { Suspense } from "react";

export const metadata = { title: "Create an account" };

export default function SignUpPage() {
  return (
    <main
      id="content"
      className="-mb-20 flex min-h-[70vh] items-center justify-center bg-ivory px-5 py-14 sm:-mb-28"
    >
      <Suspense>
        <SignUp />
      </Suspense>
    </main>
  );
}
