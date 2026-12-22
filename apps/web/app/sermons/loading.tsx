import { Skeleton } from "@repo/ui/components/skeleton";
import { PageMain } from "@/components/page";

export default function Loading() {
  return (
    <PageMain width="wide" className="space-y-10" aria-busy>
      <span role="status" className="sr-only">
        Loading sermons…
      </span>
      <div className="space-y-4">
        <Skeleton className="h-12 w-56" />
        <Skeleton className="h-6 w-full max-w-xl" />
      </div>
      <Skeleton className="h-64 rounded-xl sm:h-48 lg:h-28" />
      <div className="grid gap-x-7 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="space-y-3">
            <Skeleton className="aspect-video rounded-xl" />
            <Skeleton className="h-5 w-4/5" />
            <Skeleton className="h-4 w-2/5" />
          </div>
        ))}
      </div>
    </PageMain>
  );
}
