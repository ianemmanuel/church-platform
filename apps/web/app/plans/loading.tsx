export default function Loading() {
  return (
    <main
      className="mx-auto max-w-4xl space-y-6 px-6 py-12"
      aria-busy="true"
      aria-live="polite"
    >
      <span className="sr-only">Loading reading plans…</span>
      <div className="h-10 w-48 animate-pulse rounded-md bg-muted" />
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-36 animate-pulse rounded-xl bg-muted" />
      ))}
    </main>
  );
}
