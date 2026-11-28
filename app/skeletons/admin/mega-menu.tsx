import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader } from "~/skeletons/parts";

/** Admin mega menu (admin/mega-menu.tsx): PageHeader + the lg:grid-cols-2
 *  cards, each with the h-36 preview pane, the mode toggle and a footer. */
export function AdminMegaMenuSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <SkeletonPanelHeader count={false} />
      <div className="grid gap-3 lg:grid-cols-2" aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 shadow-1">
            <div className="relative h-36 overflow-hidden rounded-md border border-border bg-surface-tint">
              <Skeleton className="absolute start-4 top-4 h-2 w-3/4 rounded" />
              <Skeleton className="absolute start-4 top-9 h-1.5 w-2/3 rounded" />
              <Skeleton className="absolute start-4 top-14 h-1.5 w-1/2 rounded" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Skeleton className="h-[46px] w-full rounded-md" />
              <Skeleton className="h-[46px] w-full rounded-md" />
            </div>
            <Skeleton className="h-[46px] w-full rounded-md" />
            <div className="flex justify-end gap-2 border-t border-border pt-3">
              <Skeleton className="h-[30px] w-16" />
              <Skeleton className="h-[38px] w-24 rounded-md" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
