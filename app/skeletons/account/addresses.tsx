import { Skeleton } from "~/components/ui/Skeleton";

/** Account addresses (account/addresses.tsx): header + add button, then a
 *  2-column card grid (title + badge, phones, address, footer actions). */
export function AccountAddressesSkeleton() {
  return (
    <div aria-busy="true">
      <div className="flex flex-wrap items-center justify-between gap-2" aria-hidden="true">
        <Skeleton className="h-5 w-32" />
        <Skeleton className="h-[30px] w-24" />
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2" aria-hidden="true">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="rounded-lg border border-border bg-surface p-4">
            <div className="flex items-start justify-between gap-2">
              <Skeleton className="h-5 w-24" />
              <Skeleton className="h-6 w-16 rounded-md" />
            </div>
            <Skeleton className="mt-2 h-4 w-full" />
            <Skeleton className="mt-1 h-4 w-2/3" />
            <div className="mt-3 flex items-center gap-2 border-t border-border pt-3">
              <Skeleton className="h-[30px] w-16" />
              <Skeleton className="h-[30px] w-16" />
              <Skeleton className="ms-auto h-[30px] w-20" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
