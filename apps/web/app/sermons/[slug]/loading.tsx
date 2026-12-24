import { Skeleton } from "@repo/ui/components/skeleton";
import { PageMain } from "@/components/page";

export default function Loading() {
  return (
    <PageMain width="wide" aria-busy>
      <span role="status" className="sr-only">
        Loading sermon…
      </span>
      <div className="mx-auto flex max-w-3xl flex-col items-center gap-5 pt-16">
        <Skeleton className="h-5 w-32" />
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-7 w-4/5" />
        <Skeleton className="h-5 w-64" />
      </div>
      <Skeleton className="mx-auto mt-12 aspect-video max-w-5xl rounded-xl" />
      <div className="mx-auto mt-14 max-w-[39rem] space-y-4">
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} className="h-5" />
        ))}
      </div>
    </PageMain>
  );
}
