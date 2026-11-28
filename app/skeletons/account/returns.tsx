import { Skeleton } from "~/components/ui/Skeleton";

/** Account returns (account/returns.tsx): notice bar + request cards
 *  (number + date | status chips, optional exchange box). */
export function AccountReturnsSkeleton() {
  return (
    <div aria-busy="true">
      <Skeleton className="mb-4 h-11 w-full rounded-md" aria-hidden="true" />
      <ul className="flex flex-col gap-3" aria-hidden="true">
        {Array.from({ length: 4 }, (_, i) => (
          <li key={i} className="rounded-md border border-border bg-surface p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex flex-wrap items-center gap-2">
                <Skeleton className="h-5 w-32" />
                <Skeleton className="h-4 w-28" />
              </span>
              <Skeleton className="h-6 w-24 rounded-md" />
            </div>
            <Skeleton className="mt-2 h-4 w-full" />
          </li>
        ))}
      </ul>
    </div>
  );
}
