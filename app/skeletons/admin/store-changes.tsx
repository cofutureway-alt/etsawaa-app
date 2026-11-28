import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader, SkeletonTabs } from "~/skeletons/parts";

/** Admin store changes (admin/store-changes.tsx): PageHeader + pending count,
 *  the pending/decided tab nav, then the change-request cards (p-4 with diff
 *  rows) and their approve/reject buttons. */
export function AdminStoreChangesSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <SkeletonPanelHeader count={false} />
      <SkeletonTabs widths={["w-28", "w-28"]} />
      <ul className="flex flex-col gap-4" aria-hidden="true">
        {Array.from({ length: 4 }, (_, i) => (
          <li key={i} className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 shadow-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-3">
                <Skeleton className="size-11 shrink-0 rounded-lg" />
                <span className="flex flex-col gap-1.5"><Skeleton className="h-4 w-44" /><Skeleton className="h-3.5 w-28" /></span>
              </span>
              <Skeleton className="h-3.5 w-32" />
            </div>
            <div className="flex flex-col gap-2">
              {Array.from({ length: 3 }, (_, j) => (
                <div key={j} className="flex items-center gap-3">
                  <Skeleton className="h-3.5 w-24" />
                  <Skeleton className="h-3.5 w-40 max-w-full" />
                  <Skeleton className="h-3.5 w-40 max-w-full" />
                </div>
              ))}
            </div>
            <div className="flex flex-wrap gap-2 border-t border-border pt-3">
              <Skeleton className="h-[38px] w-32 rounded-md" />
              <Skeleton className="h-[38px] w-28 rounded-md" />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
