import { Skeleton } from "~/components/ui/Skeleton";

/**
 * site-map.tsx — the page adds its own max-w-page px-4 py-8 gap-6 wrapper:
 * title block + count pills, two tips cards, the h-12 search bar, then
 * category sections with 1/2/3-column link blocks.
 */
export function SiteMapSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-page flex-col gap-6 px-4 py-8" aria-busy="true">
      <span className="flex flex-col gap-3" aria-hidden="true">
        <Skeleton className="h-8 w-64 max-w-full sm:h-9" />
        <Skeleton className="h-5 w-full max-w-3xl" />
        <span className="flex flex-wrap gap-2">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-8 w-24 rounded-full" />
          ))}
        </span>
      </span>
      <section className="grid gap-3 md:grid-cols-2" aria-hidden="true">
        {Array.from({ length: 2 }, (_, i) => (
          <div key={i} className="rounded-lg border border-border bg-surface p-4 shadow-1">
            <Skeleton className="h-5 w-36" />
            <Skeleton className="mt-2 h-4 w-full" />
            <Skeleton className="mt-1.5 h-4 w-5/6" />
          </div>
        ))}
      </section>
      <Skeleton className="h-12 w-full rounded-lg" aria-hidden="true" />
      <nav className="flex flex-col gap-4" aria-hidden="true">
        {Array.from({ length: 2 }, (_, s) => (
          <section key={s} className="rounded-lg border border-border bg-surface p-5 shadow-1">
            <Skeleton className="h-6 w-48" />
            <div className="mt-4 gap-6 sm:columns-2 lg:columns-3">
              {Array.from({ length: 6 }, (_, b) => (
                <div key={b} className="mb-5 flex flex-col gap-2">
                  <Skeleton className="h-4 w-40" />
                  <Skeleton className="h-3.5 w-32" />
                  <Skeleton className="h-3.5 w-36" />
                </div>
              ))}
            </div>
          </section>
        ))}
      </nav>
    </div>
  );
}
