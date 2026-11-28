import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader } from "~/skeletons/parts";

/** Admin banners (admin/banners.tsx): PageHeader + count + new banner, then
 *  the 1 / 2 / 3-column card grid with aspect-[16/9] media and a footer bar. */
export function AdminBannersSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true">
      <SkeletonPanelHeader actions={<Skeleton className="h-[30px] w-36 rounded-md" />} />
      <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3" aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => (
          <li key={i} className="flex flex-col overflow-hidden rounded-lg border border-border bg-surface shadow-1">
            <Skeleton className="aspect-[16/9] w-full rounded-none" />
            <div className="flex flex-col gap-2 p-4">
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-3.5 w-1/2" />
            </div>
            <div className="mt-auto flex flex-wrap justify-end gap-2 border-t border-border p-3 pt-3">
              <Skeleton className="h-[30px] w-16" />
              <Skeleton className="h-[30px] w-16" />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
