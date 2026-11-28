import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader } from "~/skeletons/parts";

/** Admin contact inbox (admin/contact.tsx): PageHeader, the filter card
 *  (rounded-full chips + min-h-10 search), then the divided message rows. */
export function AdminContactSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <SkeletonPanelHeader count={false} subtitle={false} />
      <div className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-3 shadow-1" aria-hidden="true">
        <div className="flex items-center gap-1.5">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-9 w-24 rounded-full" />
          ))}
          <Skeleton className="mx-1 h-5 w-px" />
          <Skeleton className="ms-auto h-10 flex-1 min-w-40 rounded-md" />
        </div>
      </div>
      <ul className="flex flex-col divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface shadow-1" aria-hidden="true">
        {Array.from({ length: 8 }, (_, i) => (
          <li key={i} className="flex flex-col gap-1.5 px-4 py-3 sm:flex-row sm:items-center sm:gap-4">
            <Skeleton className="h-5 w-20 rounded-full" />
            <Skeleton className="h-4 w-64 max-w-full" />
            <Skeleton className="h-3.5 w-40 sm:ms-auto" />
            <Skeleton className="h-6 w-20 rounded-full" />
          </li>
        ))}
      </ul>
    </div>
  );
}
