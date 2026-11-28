import { Skeleton, SkeletonProductCard } from "~/components/ui/Skeleton";

/**
 * store.tsx — breadcrumbs, the store header card (banner h-28 sm:h-40 with the
 * size-16 logo pulled up over it), then the 250px filter sidebar beside the
 * product grid (2 / 3 / 4 columns at 375 / 768 / 1280).
 */
export function StoreSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <Skeleton className="h-4 w-48" aria-hidden="true" />
      <div aria-hidden="true" className="overflow-hidden rounded-lg border border-border bg-surface">
        <Skeleton className="h-28 w-full rounded-none sm:h-40" />
        <div className="flex flex-wrap items-center gap-3 p-4">
          <Skeleton className="size-16 shrink-0 rounded-full border-4 border-surface" />
          <span className="flex min-w-0 flex-1 flex-col gap-1.5">
            <Skeleton className="h-6 w-44" />
            <Skeleton className="h-4 w-64 max-w-full" />
          </span>
        </div>
      </div>
      <div className="grid gap-5 lg:grid-cols-[250px_minmax(0,1fr)]">
        <aside
          aria-hidden="true"
          className="hidden self-start rounded-lg border border-border bg-surface p-3 lg:block"
        >
          <Skeleton className="mb-3 h-5 w-24" />
          <div className="flex flex-col gap-3">
            {Array.from({ length: 3 }, (_, g) => (
              <div key={g} className="flex flex-col gap-2 border-t border-border pt-3 first:border-t-0 first:pt-0">
                <Skeleton className="h-4 w-28" />
                {Array.from({ length: 3 }, (_, i) => (
                  <Skeleton key={i} className={`h-3.5 ${["w-40", "w-32", "w-24"][i]}`} />
                ))}
              </div>
            ))}
          </div>
        </aside>
        <section className="flex min-w-0 flex-col gap-3" aria-hidden="true">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Skeleton className="h-8 w-64 max-w-full" />
            <Skeleton className="h-10 w-24" />
          </div>
          <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: 8 }, (_, i) => (
              <li key={i} className="min-w-0">
                <SkeletonProductCard />
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
