import { Skeleton } from "~/components/ui/Skeleton";

/** Account order detail (account/order-detail.tsx): back line, title + status
 *  chip, action strip, vendor-group cards with item rows, totals card with a
 *  cancel form. */
export function AccountOrderDetailSkeleton() {
  return (
    <div aria-busy="true">
      <Skeleton className="h-4 w-24" aria-hidden="true" />
      <div className="mt-1 flex flex-wrap items-center justify-between gap-2" aria-hidden="true">
        <Skeleton className="h-7 w-36" />
        <Skeleton className="h-6 w-24 rounded-md" />
      </div>
      <div className="mt-3 flex flex-wrap gap-2" aria-hidden="true">
        <Skeleton className="h-9 w-28 rounded-md" />
        <Skeleton className="h-9 w-32 rounded-md" />
      </div>
      <div className="mt-4 flex flex-col gap-4">
        {Array.from({ length: 2 }, (_, g) => (
          <section key={g} aria-hidden="true" className="rounded-md border border-border bg-surface p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-6 w-24 rounded-md" />
            </div>
            <ul className="mt-2 flex flex-col divide-y divide-border">
              {Array.from({ length: 2 }, (_, i) => (
                <li key={i} className="py-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Skeleton className="h-4 w-48" />
                    <Skeleton className="h-5 w-16" />
                  </div>
                  <Skeleton className="mt-1.5 h-3.5 w-24" />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <section aria-hidden="true" className="mt-4 rounded-md border border-border bg-surface p-4">
        <div className="flex flex-col gap-1.5">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex justify-between">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-4 w-16" />
            </div>
          ))}
          <div className="flex justify-between border-t border-border pt-1.5">
            <Skeleton className="h-5 w-20" />
            <Skeleton className="h-6 w-20" />
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Skeleton className="h-[38px] w-56" />
          <Skeleton className="h-9 w-32 rounded-md" />
        </div>
      </section>
    </div>
  );
}
