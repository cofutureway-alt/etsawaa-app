import { Skeleton } from "~/components/ui/Skeleton";

/** Account overview (account/overview.tsx): 3 stat tiles, then recent-orders
 *  and refunds sections, each with 5 card rows (number + date + chip + total). */
export function AccountOverviewSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <div className="grid grid-cols-3 gap-3" aria-hidden="true">
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="rounded-lg border border-border bg-surface p-4">
            <Skeleton className="h-8 w-10" />
            <Skeleton className="mt-1.5 h-4 w-16 max-w-full" />
          </div>
        ))}
      </div>
      {[5, 5].map((rows, s) => (
        <section key={s} className="flex flex-col gap-2" aria-hidden="true">
          <div className="flex items-center justify-between">
            <Skeleton className="h-5 w-28" />
            <Skeleton className="h-4 w-16" />
          </div>
          <ul className="mt-2 flex flex-col gap-2.5">
            {Array.from({ length: rows }, (_, i) => (
              <li key={i} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-md border border-border bg-surface p-4">
                <Skeleton className="h-5 w-24" />
                <Skeleton className="h-4 w-28" />
                <Skeleton className="ms-auto h-6 w-16 rounded-full" />
                <Skeleton className="h-5 w-16" />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
