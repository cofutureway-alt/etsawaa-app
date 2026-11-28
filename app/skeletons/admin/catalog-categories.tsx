import { Skeleton } from "~/components/ui/Skeleton";

/** Admin category tree (admin/catalog/categories.tsx): the hero banner card
 *  (count badge + button), then the drag tree panel (p-4 sm:p-6): root rows
 *  (px-3.5 py-2.5 cards, size-9 thumbs) with nested indented children. */
export function AdminCatalogCategoriesSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true">
      <div
        aria-hidden="true"
        className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4 shadow-1 sm:p-6 md:flex-row md:items-center md:justify-between"
      >
        <span className="flex flex-col gap-2">
          <span className="flex items-center gap-2">
            <Skeleton className="h-7 w-48" />
            <Skeleton className="h-6 w-24 rounded-full" />
          </span>
          <Skeleton className="h-4 w-full max-w-md" />
        </span>
        <Skeleton className="h-[38px] w-40 rounded-md" />
      </div>
      <div className="rounded-lg border border-border bg-surface p-4 shadow-1 sm:p-6" aria-hidden="true">
        <ul className="flex flex-col gap-1.5">
          {Array.from({ length: 5 }, (_, i) => (
            <li key={i} className="flex flex-col gap-1.5">
              <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2.5 rounded-lg border border-border bg-surface px-3.5 py-2.5 shadow-1">
                <span className="flex items-center gap-2.5">
                  <Skeleton className="size-9 shrink-0 rounded-md" />
                  <Skeleton className="h-4 w-44 max-w-full" />
                </span>
                <span className="flex items-center gap-2">
                  <Skeleton className="h-6 w-16 rounded-full" />
                  <Skeleton className="size-7 rounded-md" />
                </span>
              </div>
              {i < 3 ? (
                <ul className="ms-3 flex flex-col gap-1.5 border-s-2 border-border/60 ps-2.5 sm:ms-5 sm:ps-3.5">
                  {Array.from({ length: 2 }, (_, j) => (
                    <li key={j} className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2.5 rounded-lg border border-border bg-surface px-3.5 py-2.5">
                      <span className="flex items-center gap-2.5">
                        <Skeleton className="size-9 shrink-0 rounded-md" />
                        <Skeleton className="h-4 w-36 max-w-full" />
                      </span>
                      <Skeleton className="h-6 w-16 rounded-full" />
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
