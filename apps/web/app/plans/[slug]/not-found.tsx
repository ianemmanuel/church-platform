import Link from "next/link";

export default function PlanNotFound() {
  return (
    <main className="mx-auto max-w-3xl space-y-4 px-6 py-16">
      <h1 className="text-2xl font-semibold">Reading plan not found</h1>
      <p className="text-muted-foreground">
        It may no longer be listed. If you had started it, it is still in{" "}
        <Link href="/account" className="underline underline-offset-4">
          your account
        </Link>
        .
      </p>
      <Link href="/plans" className="underline underline-offset-4">
        All reading plans
      </Link>
    </main>
  );
}
