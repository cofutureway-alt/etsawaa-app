import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonTableRows } from "~/components/ui/Skeleton";

/** Vendor products (vendor/products.tsx): custom header + count chip, the
 *  6-tile KPI strip (2/3/6 cols), search (max-w-xl), status tablist, then the
 *  8-column DataTable with size-12 product thumbs. */
export function VendorProductsSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <div className="flex flex-wrap items-center justify-between gap-3" aria-hidden="true">
        <span className="flex items-center gap-2">
          <Skeleton className="h-7 w-40" />
          <Skeleton className="h-6 w-10 rounded-full" />
        </span>
        <Skeleton className="h-[38px] w-40 rounded-md" />
      </div>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6" aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => (
          <li key={i} className="rounded-lg border border-border bg-surface px-3.5 py-3 shadow-1">
            <Skeleton className="h-3.5 w-16" />
            <Skeleton className="mt-1.5 h-5 w-10" />
          </li>
        ))}
      </ul>
      <Skeleton className="h-10 w-full max-w-xl rounded-md" aria-hidden="true" />
      <div className="flex flex-wrap gap-1.5 rounded-lg border border-border bg-surface p-2 shadow-1" aria-hidden="true">
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className={`h-8 ${["w-20", "w-24", "w-20", "w-24", "w-16"][i]} rounded-md`} />
        ))}
      </div>
      <div aria-hidden="true">
        <SkeletonTableRows
          columns={[
            { head: "w-16", cell: "size-12 rounded-md" },
            { head: "w-40", cell: "w-44" },
            { head: "w-20", cell: "w-20" },
            { head: "w-16", cell: "w-14" },
            { head: "w-16", cell: "w-12" },
            { head: "w-16", cell: "w-14" },
            { head: "w-24", cell: "w-20" },
            { head: "w-16", cell: "w-20", center: true },
          ]}
          rows={10}
        />
      </div>
    </div>
  );
}
