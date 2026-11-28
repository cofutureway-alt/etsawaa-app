import { Skeleton } from "~/components/ui/Skeleton";

/** One BlogCard tile: 600/315 cover, body with two-line title, excerpt, footer. */
function SkeletonBlogCard() {
  return (
    <div
      aria-hidden="true"
      className="flex h-full w-full flex-col overflow-hidden rounded-xl border border-border bg-surface shadow-1"
    >
      <Skeleton className="aspect-[600/315] w-full rounded-none border-b border-border" />
      <div className="flex flex-1 flex-col gap-2 p-4">
        <Skeleton className="h-5 w-full" />
        <Skeleton className="h-5 w-2/3" />
        <Skeleton className="mt-1 h-4 w-full" />
        <Skeleton className="h-4 w-5/6" />
        <Skeleton className="mt-auto h-3.5 w-1/2" />
      </div>
    </div>
  );
}

/** blog.tsx — max-w-[1200px] wrapper (the page adds its own), title block,
 *  category chip row, then the 1 / 2 / 3-column card grid. */
export function BlogSkeleton() {
  return (
    <div className="mx-auto w-full max-w-[1200px] px-4 py-6" aria-busy="true">
      <Skeleton className="h-4 w-40" aria-hidden="true" />
      <span className="mt-2 flex flex-col gap-1.5" aria-hidden="true">
        <Skeleton className="h-8 w-64 max-w-full sm:h-9" />
        <Skeleton className="h-4 w-full max-w-2xl" />
      </span>
      <div className="-mx-4 mt-4 flex gap-1.5 overflow-hidden px-4 sm:mx-0 sm:flex-wrap sm:px-0" aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-[34px] w-24 shrink-0 rounded-full" />
        ))}
      </div>
      <ul className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => (
          <li key={i} className="flex">
            <SkeletonBlogCard />
          </li>
        ))}
      </ul>
    </div>
  );
}
