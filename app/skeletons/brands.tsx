import { Skeleton } from "~/components/ui/Skeleton";

/** The brand tile (brands.tsx): 3/2 white logo plate + name line. */
function SkeletonBrandCard() {
  return (
    <div aria-hidden="true" className="flex h-full flex-col gap-2 rounded-xl border border-border bg-surface p-2.5 shadow-1">
      <Skeleton className="aspect-[3/2] w-full rounded-lg" />
      <span className="flex flex-col gap-0.5 px-1 pb-0.5">
        <span className="flex h-5 items-center"><Skeleton className="h-3.5 w-3/4" /></span>
        <span className="flex h-[15px] items-center"><Skeleton className="h-2.5 w-1/2" /></span>
      </span>
    </div>
  );
}

/** brands.tsx — title + h-11 rounded-full search, mobile letter chips, then
 *  the 15rem letter sidebar beside the 2 / 3 / 4 / 5-column brand grid. */
export function BrandsSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <Skeleton className="h-4 w-48" aria-hidden="true" />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between" aria-hidden="true">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-11 w-full rounded-full sm:max-w-sm" />
      </div>
      <div className="flex flex-col gap-2 lg:hidden" aria-hidden="true">
        <div className="flex gap-2 overflow-hidden">
          {Array.from({ length: 10 }, (_, i) => (
            <Skeleton key={i} className="size-9 shrink-0 rounded-full" />
          ))}
        </div>
        <div className="flex gap-2 overflow-hidden">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-9 w-24 shrink-0 rounded-full" />
          ))}
        </div>
      </div>
      <div className="grid items-start gap-5 lg:grid-cols-[15rem_minmax(0,1fr)]">
        <aside
          aria-hidden="true"
          className="sticky top-24 hidden flex-col gap-4 rounded-xl border border-border bg-surface p-3 shadow-1 lg:flex"
        >
          {/* "by category": All + the 10 main categories (py-2 text-sm rows) */}
          <div className="flex flex-col gap-0.5">
            <span className="flex h-5 items-center px-2.5 pb-1"><Skeleton className="h-3 w-24" /></span>
            {Array.from({ length: 11 }, (_, i) => (
              <span key={i} className="flex h-9 items-center gap-2.5 px-2.5">
                <Skeleton className="size-4 shrink-0" />
                <Skeleton className={`h-3.5 ${["w-12", "w-24", "w-32", "w-28", "w-20", "w-24", "w-32", "w-28", "w-24", "w-20", "w-28"][i]}`} />
              </span>
            ))}
          </div>
          <div className="flex flex-col gap-2 border-t border-border pt-3">
            <span className="flex h-4 items-center px-1"><Skeleton className="h-3 w-20" /></span>
            <div className="grid grid-cols-6 gap-1">
              {Array.from({ length: 24 }, (_, i) => (
                <Skeleton key={i} className="h-9 w-full rounded-md" />
              ))}
            </div>
          </div>
        </aside>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5" aria-hidden="true">
          {Array.from({ length: 10 }, (_, i) => (
            <li key={i} className="min-w-0">
              <SkeletonBrandCard />
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
