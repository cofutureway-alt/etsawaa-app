import { Skeleton } from "~/components/ui/Skeleton";

/** Account orders (account/orders.tsx): 4 status chips, then order cards
 *  (number + date | status chip + total, then an action-buttons strip). */
export function AccountOrdersSkeleton() {
  return (
    <div aria-busy="true">
      <div className="flex flex-wrap gap-2" aria-hidden="true">
        {["w-24", "w-28", "w-32", "w-28"].map((w, i) => (
          <Skeleton key={i} className={`h-8 ${w}`} />
        ))}
      </div>
      <ul className="mt-4 flex flex-col gap-3" aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => (
          <li key={i} className="rounded-md border border-border bg-surface p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex flex-wrap items-center gap-2">
                <Skeleton className="h-5 w-28" />
                <Skeleton className="h-4 w-32" />
              </span>
              <span className="flex items-center gap-2">
                <Skeleton className="h-6 w-20 rounded-md" />
                <Skeleton className="h-5 w-20" />
              </span>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Skeleton className="h-8 w-24 rounded-md" />
              <Skeleton className="h-8 w-28 rounded-md" />
              <Skeleton className="h-8 w-20 rounded-md" />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
