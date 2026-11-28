import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader } from "~/skeletons/parts";

/** Admin size types (admin/catalog/size-types.tsx): PageHeader + count, then
 *  stacked type cards (rounded-xl p-4 sm:p-5) with an inner lg:grid-cols-2
 *  split: size chips | category chips, and the add-size form strip. */
export function AdminCatalogSizeTypesSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <SkeletonPanelHeader actions={<Skeleton className="h-[30px] w-32" />} />
      <ul className="flex flex-col gap-4" aria-hidden="true">
        {Array.from({ length: 4 }, (_, i) => (
          <li key={i} className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-4 shadow-1 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-[30px] w-16" />
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="flex flex-col gap-2">
                <Skeleton className="h-3.5 w-24" />
                <div className="flex flex-wrap gap-1.5">
                  {Array.from({ length: 8 }, (_, j) => (
                    <Skeleton key={j} className="h-7 w-12 rounded-md" />
                  ))}
                </div>
                <div className="mt-2 flex flex-wrap items-end gap-2">
                  <Skeleton className="h-[46px] w-28" />
                  <Skeleton className="h-[46px] w-28" />
                  <Skeleton className="h-[38px] w-24 rounded-md" />
                </div>
              </div>
              <div className="flex flex-col gap-2">
                <Skeleton className="h-3.5 w-28" />
                <div className="flex flex-wrap gap-1.5">
                  {Array.from({ length: 6 }, (_, j) => (
                    <Skeleton key={j} className="h-7 w-24 rounded-full" />
                  ))}
                </div>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
