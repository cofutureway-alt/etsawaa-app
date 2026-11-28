import { Skeleton } from "~/components/ui/Skeleton";

/**
 * blog.$slug.tsx — article grid (text column beside the sticky 240px TOC on
 * lg), 1200/630 cover, prose lines, then the related-posts grid.
 */
export function BlogPostSkeleton() {
  return (
    <div className="mx-auto w-full max-w-[1200px] px-4 py-6" aria-busy="true">
      <Skeleton className="h-4 w-40" aria-hidden="true" />
      <div className="mt-3 grid gap-8 lg:grid-cols-[minmax(0,68ch)_240px] lg:justify-between">
        <article aria-hidden="true" className="flex min-w-0 flex-col">
          <Skeleton className="h-8 w-full max-w-xl sm:h-9" />
          <Skeleton className="mt-1.5 h-4 w-40" />
          <Skeleton className="mt-4 aspect-[1200/630] w-full rounded-md" />
          <div className="mt-5 flex flex-col gap-3">
            <Skeleton className="h-5 w-full" />
            <Skeleton className="h-5 w-5/6" />
            <Skeleton className="h-5 w-4/6" />
            <Skeleton className="mt-2 h-5 w-full" />
            <Skeleton className="h-5 w-3/4" />
          </div>
        </article>
        <aside aria-hidden="true" className="hidden lg:block">
          <div className="sticky top-24 rounded-md border border-border bg-surface p-3">
            <Skeleton className="h-4 w-24" />
            <div className="mt-3 flex flex-col gap-2">
              {Array.from({ length: 5 }, (_, i) => (
                <Skeleton key={i} className={`h-3.5 ${["w-full", "w-5/6", "w-4/6", "w-5/6", "w-3/6"][i]}`} />
              ))}
            </div>
          </div>
        </aside>
      </div>
      <section className="mt-8" aria-hidden="true">
        <Skeleton className="h-6 w-32" />
        <ul className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 3 }, (_, i) => (
            <li key={i} className="flex flex-col overflow-hidden rounded-xl border border-border bg-surface">
              <Skeleton className="aspect-[600/315] w-full rounded-none border-b border-border" />
              <div className="flex flex-1 flex-col gap-2 p-4">
                <Skeleton className="h-5 w-full" />
                <Skeleton className="h-4 w-2/3" />
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
