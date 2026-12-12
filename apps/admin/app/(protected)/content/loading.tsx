export default function Loading() {
  return (
    <main className="mx-auto w-full max-w-4xl space-y-4 p-6" aria-busy="true">
      <span className="sr-only">Loading…</span>
      <div className="h-8 w-40 animate-pulse rounded-md bg-muted" />
      <div className="h-40 animate-pulse rounded-xl bg-muted" />
      <div className="h-64 animate-pulse rounded-xl bg-muted" />
    </main>
  );
}
