import { Skeleton } from "~/components/ui/Skeleton";

/** Vendor orders (vendor/orders.tsx): header + count, the filter card
 *  (search + status select), then order-group cards (items divide list,
 *  fulfillment form strip, print chips) and the pager. */
export function VendorOrdersSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <div className="flex flex-wrap items-center justify-between gap-3" aria-hidden="true">
        <span className="flex items-center gap-2">
          <Skeleton className="h-7 w-36" />
          <Skeleton className="h-6 w-10 rounded-full" />
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2.5 rounded-lg border border-border bg-surface p-3 shadow-1" aria-hidden="true">
        <Skeleton className="h-[38px] min-w-48 flex-1 rounded-md" />
        <Skeleton className="h-[38px] w-44 rounded-md" />
      </div>
      <div className="flex flex-col gap-3.5" aria-hidden="true">
        {Array.from({ length: 3 }, (_, g) => (
          <section key={g} className="rounded-lg border border-border bg-surface p-4 shadow-1 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Skeleton className="h-5 w-48" />
              <Skeleton className="h-6 w-24 rounded-md" />
            </div>
            <ul className="mt-2 divide-y divide-border">
              {Array.from({ length: 2 }, (_, i) => (
                <li key={i} className="flex items-center gap-3 py-2">
                  <Skeleton className="size-10 shrink-0 rounded-md" />
                  <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <Skeleton className="h-4 w-3/4" />
                    <Skeleton className="h-3.5 w-20" />
                  </span>
                  <Skeleton className="h-4 w-14" />
                </li>
              ))}
            </ul>
            <div className="mt-3 flex flex-wrap items-center gap-2 rounded-md border border-border bg-surface-alt p-3">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-[38px] min-w-40 flex-1 rounded-md" />
              <Skeleton className="h-[38px] w-24 rounded-md" />
            </div>
            <div className="mt-2 flex gap-2">
              <Skeleton className="h-8 w-28 rounded-md" />
              <Skeleton className="h-8 w-32 rounded-md" />
            </div>
          </section>
        ))}
      </div>
      <div className="mt-1 flex items-center justify-center gap-1.5" aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="size-10 rounded-md" />
        ))}
      </div>
    </div>
  );
}
