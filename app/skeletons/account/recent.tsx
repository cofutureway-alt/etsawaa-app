import { Skeleton } from "~/components/ui/Skeleton";

/** Account recently-viewed (account/recent.tsx): clear button + product tiles
 *  (square image, name, price) in a 2/3-column grid. */
export function AccountRecentSkeleton() {
  return (
    <div aria-busy="true">
      <Skeleton className="h-8 w-28" aria-hidden="true" />
      <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => (
          <li key={i} className="rounded-md border border-border bg-surface p-3">
            <Skeleton className="aspect-square w-full rounded-md border border-border" />
            <Skeleton className="mt-2 h-4 w-full" />
            <Skeleton className="mt-1 h-4 w-20" />
          </li>
        ))}
      </ul>
    </div>
  );
}
