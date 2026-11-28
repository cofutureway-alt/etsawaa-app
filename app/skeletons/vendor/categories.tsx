import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader } from "~/skeletons/parts";

/** Vendor category tree (vendor/categories.tsx): PageHeader, the 3-tile stat
 *  strip (sm:grid-cols-3), the h-11 search, then collapsible category
 *  accordions (summary p-4, sub-category chips sm:2 xl:3). */
export function VendorCategoriesSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <SkeletonPanelHeader count={false} />
      <div className="grid gap-3 sm:grid-cols-3" aria-hidden="true">
        <div className="rounded-lg border border-border bg-surface p-4 shadow-1">
          <Skeleton className="h-3.5 w-24" />
          <Skeleton className="mt-1.5 h-6 w-12" />
        </div>
        <div className="rounded-lg border border-border bg-surface p-4 shadow-1 sm:col-span-2">
          <Skeleton className="h-3.5 w-32" />
          <Skeleton className="mt-1.5 h-6 w-16" />
        </div>
      </div>
      <Skeleton className="h-11 w-full rounded-md" aria-hidden="true" />
      <div className="flex flex-col gap-3" aria-hidden="true">
        {Array.from({ length: 5 }, (_, i) => (
          <details key={i} className="rounded-lg border border-border bg-surface shadow-1" open={i < 2}>
            <summary className="flex items-center gap-2.5 p-4">
              <Skeleton className="size-9 shrink-0 rounded-md" />
              <Skeleton className="h-4 w-44 max-w-full" />
              <Skeleton className="ms-auto h-5 w-10 rounded-full" />
            </summary>
            <ul className="grid gap-1.5 p-4 pt-0 sm:grid-cols-2 xl:grid-cols-3">
              {Array.from({ length: 6 }, (_, j) => (
                <li key={j} className="rounded-md border border-border px-3 py-2">
                  <Skeleton className="h-3.5 w-3/4" />
                </li>
              ))}
            </ul>
          </details>
        ))}
      </div>
    </div>
  );
}
