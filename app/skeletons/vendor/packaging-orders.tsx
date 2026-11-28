import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader } from "~/skeletons/parts";

/** Vendor packaging orders (vendor/packaging-orders.tsx, id
 *  vendor-packaging-orders): PageHeader + count + the solid orders link, then
 *  the order row list (rounded-lg border p-3). */
export function VendorPackagingOrdersSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <SkeletonPanelHeader actions={<Skeleton className="h-[38px] w-36 rounded-md" />} />
      <ul className="flex flex-col gap-2" aria-hidden="true">
        {Array.from({ length: 8 }, (_, i) => (
          <li key={i} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-lg border border-border bg-surface p-3 shadow-1">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-6 w-20 rounded-md" />
            <Skeleton className="h-3.5 w-40" />
            <Skeleton className="ms-auto h-4 w-20" />
          </li>
        ))}
      </ul>
    </div>
  );
}
