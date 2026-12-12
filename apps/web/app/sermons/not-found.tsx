import Link from "next/link";

export default function SermonNotFound() {
  return (
    <main className="mx-auto max-w-xl space-y-4 px-6 py-24 text-center">
      <h1 className="text-2xl font-semibold">Sermon not found</h1>
      <p className="text-muted-foreground">
        This sermon does not exist or is not published.
      </p>
      <Link href="/sermons" className="underline underline-offset-4">
        Browse all sermons
      </Link>
    </main>
  );
}
