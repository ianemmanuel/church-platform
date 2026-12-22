import { Skeleton } from "@repo/ui/components/skeleton";

/** Shaped like every section: a title, a row of figures or tabs, a card. */
export default function Loading() {
  return (
    <main
      id="content"
      aria-busy="true"
      className="mx-auto w-full max-w-[88rem] space-y-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-8"
    >
      <span role="status" className="sr-only">
        Loading…
      </span>
      <div className="space-y-3">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-5 w-full max-w-md" />
      </div>
      <Skeleton className="h-11 max-w-lg" />
      <Skeleton className="h-96 rounded-xl" />
    </main>
  );
}
