import { SignUp } from "@clerk/nextjs";
import Link from "next/link";
import { Suspense } from "react";

export const metadata = { title: "Create an account" };

export default function SignUpPage() {
  return (
    <main
      id="content"
      className="-mb-20 flex min-h-[70vh] items-center justify-center bg-ivory px-5 py-14 sm:-mb-28"
    >
      <div className="flex flex-col items-center gap-4">
        <Suspense>
          <SignUp />
        </Suspense>
        <p className="text-sm text-muted-foreground">
          <Link
            href="/privacy"
            className="inline-flex min-h-11 items-center underline"
          >
            How we use your information
          </Link>
        </p>
      </div>
    </main>
  );
}
