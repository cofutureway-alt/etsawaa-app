import { Skeleton } from "~/components/ui/Skeleton";

/** The store tile (VendorCard): size-14 logo head, category chips, footer bar. */
function SkeletonVendorCard() {
  return (
    <div
      aria-hidden="true"
      className="flex h-full flex-col rounded-lg border border-border bg-surface"
    >
      <div className="flex min-w-0 items-start gap-3 p-3">
        <Skeleton className="size-14 shrink-0 rounded-lg" />
        <span className="flex min-w-0 flex-1 flex-col gap-1.5">
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-3.5 w-1/2" />
        </span>
      </div>
      <div className="flex flex-wrap gap-1 px-3 pb-3">
        {Array.from({ length: 3 }, (_, i) => (
          <Skeleton key={i} className={`h-6 ${["w-16", "w-20", "w-14"][i]} rounded-full`} />
        ))}
      </div>
      <div className="mt-auto flex items-center justify-between gap-2 border-t border-border px-3 py-2.5">
        <Skeleton className="h-3.5 w-20" />
        <Skeleton className="h-6 w-6" />
      </div>
    </div>
  );
}

/** vendors.tsx — title, featured strip (4 cards), toolbar with two 36px
 *  selects, then the 2 / 3 / 4-column store grid. */
export function VendorsSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <Skeleton className="h-4 w-48" aria-hidden="true" />
      <Skeleton className="h-7 w-36" aria-hidden="true" />
      <section className="flex flex-col gap-3" aria-hidden="true">
        <Skeleton className="h-5 w-40" />
        <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <li key={i} className="min-w-0">
              <SkeletonVendorCard />
            </li>
          ))}
        </ul>
      </section>
      <section className="flex flex-col gap-3" aria-hidden="true">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Skeleton className="h-5 w-32" />
          <span className="flex gap-2">
            <Skeleton className="h-9 w-36" />
            <Skeleton className="h-9 w-28" />
          </span>
        </div>
        <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: 8 }, (_, i) => (
            <li key={i} className="min-w-0">
              <SkeletonVendorCard />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
