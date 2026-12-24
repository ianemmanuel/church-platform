import { Skeleton } from "@repo/ui/components/skeleton";
import { PageMain } from "@/components/page";

export default function Loading() {
  return (
    <PageMain width="wide" className="space-y-10" aria-busy>
      <span role="status" className="sr-only">
        Loading announcements…
      </span>
      <div className="space-y-4">
        <Skeleton className="h-12 w-72" />
        <Skeleton className="h-6 w-48" />
      </div>
      <div className="grid gap-4 md:grid-cols-2 md:gap-5">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-40 rounded-xl" />
        ))}
      </div>
    </PageMain>
  );
}
