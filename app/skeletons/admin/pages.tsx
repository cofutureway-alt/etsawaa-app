import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader } from "~/skeletons/parts";

/** Admin static pages (admin/pages.tsx): PageHeader + count + new page, then
 *  the divided row list (title + /p/ link + badges + edit). */
export function AdminPagesSkeleton() {
  return (
    <div aria-busy="true">
      <SkeletonPanelHeader actions={<Skeleton className="h-[38px] w-32 rounded-md" />} />
      <ul className="mt-3 flex flex-col divide-y divide-border rounded-md border border-border bg-surface" aria-hidden="true">
        {Array.from({ length: 8 }, (_, i) => (
          <li key={i} className="flex flex-wrap items-center justify-between gap-2 p-3">
            <span className="flex flex-wrap items-center gap-2">
              <Skeleton className="h-4 w-48" />
              <Skeleton className="h-3.5 w-24" />
            </span>
            <span className="flex items-center gap-2">
              <Skeleton className="h-6 w-16 rounded-md" />
              <Skeleton className="h-[30px] w-20" />
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
