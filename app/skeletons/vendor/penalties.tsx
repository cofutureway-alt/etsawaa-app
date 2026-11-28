import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader } from "~/skeletons/parts";

/** Vendor penalties (vendor/penalties.tsx): PageHeader + the card list of
 *  applied penalties (rounded-md border p-3 rows). */
export function VendorPenaltiesSkeleton() {
  return (
    <div aria-busy="true">
      <SkeletonPanelHeader count={false} subtitle={false} />
      <ul className="mt-4 flex flex-col gap-2" aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => (
          <li key={i} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-surface p-3">
            <Skeleton className="h-4 w-56 max-w-full" />
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-3.5 w-28" />
          </li>
        ))}
      </ul>
    </div>
  );
}
