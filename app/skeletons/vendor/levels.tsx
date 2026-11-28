import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader } from "~/skeletons/parts";

/** Vendor levels (vendor/levels.tsx): PageHeader, the your-level card (p-5
 *  with progress), the level ladder (md:2 xl:3) and the badges grid
 *  (sm:2 xl:3). */
export function VendorLevelsSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <SkeletonPanelHeader count={false} />
      <div aria-hidden="true" className="rounded-lg border border-border bg-surface p-5 shadow-1">
        <div className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-3">
            <Skeleton className="size-12 shrink-0 rounded-full" />
            <span className="flex flex-col gap-1.5"><Skeleton className="h-5 w-40" /><Skeleton className="h-4 w-24" /></span>
          </span>
          <Skeleton className="h-6 w-16 rounded-full" />
        </div>
        <Skeleton className="mt-3 h-2.5 w-full rounded-full" />
        <Skeleton className="mt-2 h-3.5 w-56 max-w-full" />
      </div>
      <ol className="grid gap-3 md:grid-cols-2 xl:grid-cols-3" aria-hidden="true">
        {Array.from({ length: 3 }, (_, i) => (
          <li key={i} className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 shadow-1">
            <div className="flex items-center gap-3">
              <Skeleton className="size-10 shrink-0 rounded-full" />
              <Skeleton className="h-5 w-36" />
            </div>
            <div className="flex flex-col gap-1.5">
              {Array.from({ length: 3 }, (_, j) => (
                <div key={j} className="flex items-center gap-2">
                  <Skeleton className="size-3.5 rounded-full" />
                  <Skeleton className="h-3.5 w-3/4 max-w-full" />
                </div>
              ))}
            </div>
          </li>
        ))}
      </ol>
      <section className="flex flex-col gap-3" aria-hidden="true">
        <Skeleton className="h-6 w-32" />
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 3 }, (_, i) => (
            <li key={i} className="flex gap-3 rounded-lg border border-border bg-surface p-4 shadow-1">
              <Skeleton className="size-11 shrink-0 rounded-full" />
              <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-3.5 w-full max-w-[12rem]" />
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
