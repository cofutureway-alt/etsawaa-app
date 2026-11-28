import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader } from "~/skeletons/parts";

/** Admin badges (admin/badges.tsx): PageHeader + count + evaluate/new, then
 *  the 1/2/3-column card grid — goal chips, the rewards line and the footer
 *  edit/delete row. */
export function AdminBadgesSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <SkeletonPanelHeader
        actions={
          <>
            <Skeleton className="h-[38px] w-36 rounded-md" />
            <Skeleton className="h-[38px] w-28 rounded-md" />
          </>
        }
      />
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => (
          <li key={i} className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 shadow-1">
            <div className="flex items-center gap-3">
              <Skeleton className="size-11 shrink-0 rounded-full" />
              <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                <Skeleton className="h-5 w-32" />
                <Skeleton className="h-3.5 w-24" />
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {Array.from({ length: 3 }, (_, j) => (
                <Skeleton key={j} className="h-7 w-28 rounded-full" />
              ))}
            </div>
            <Skeleton className="h-3.5 w-3/4 max-w-full" />
            <div className="mt-auto flex items-center justify-between border-t border-border pt-3">
              <Skeleton className="h-3.5 w-24" />
              <span className="flex gap-2">
                <Skeleton className="h-[30px] w-16" />
                <Skeleton className="h-[30px] w-16" />
              </span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
