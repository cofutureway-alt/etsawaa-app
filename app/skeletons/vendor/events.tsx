import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader } from "~/skeletons/parts";

/** Vendor events (vendor/events.tsx): PageHeader, then event cards
 *  (rounded-xl border-2, header px-4 py-3 with a size-14 tile, discount rows
 *  sm:grid-cols-2). */
export function VendorEventsSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <SkeletonPanelHeader count={false} />
      <ul className="flex flex-col gap-4" aria-hidden="true">
        {Array.from({ length: 2 }, (_, i) => (
          <li key={i} className="overflow-hidden rounded-xl border-2 border-border bg-surface shadow-1">
            <div className="flex flex-wrap items-center gap-3 px-4 py-3">
              <Skeleton className="size-14 shrink-0 rounded-lg" />
              <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                <Skeleton className="h-5 w-48" />
                <Skeleton className="h-3.5 w-64 max-w-full" />
              </span>
              <Skeleton className="h-6 w-20 rounded-md" />
            </div>
            <div className="flex flex-col gap-3 px-4 py-3">
              <ul className="grid gap-2 sm:grid-cols-2">
                {Array.from({ length: 4 }, (_, j) => (
                  <li key={j} className="rounded-md border border-border px-3 py-2">
                    <Skeleton className="h-4 w-3/4" />
                  </li>
                ))}
              </ul>
              <Skeleton className="h-[38px] w-36 rounded-md" />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
