import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonKpis, SkeletonPanelHeader, SkeletonTabs } from "~/skeletons/parts";

/** Admin services (admin/services.tsx, id admin-services): PageHeader, 5 KPI
 *  tiles, the pill tab nav, the filter chips + h-10 search row, then service
 *  order rows (auto_1fr_auto cards). */
export function AdminServicesSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <SkeletonPanelHeader actions={<Skeleton className="h-[38px] w-40 rounded-md" />} />
      <SkeletonKpis n={5} className="grid grid-cols-2 gap-3 lg:grid-cols-5" />
      <SkeletonTabs widths={["w-28", "w-32", "w-24"]} />
      <div className="flex flex-wrap items-center justify-between gap-3" aria-hidden="true">
        <div className="flex gap-1.5">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-9 w-24 rounded-full" />
          ))}
        </div>
        <Skeleton className="h-10 w-72 max-w-full rounded-md" />
      </div>
      <ul className="flex flex-col gap-2.5" aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => (
          <li key={i} className="grid grid-cols-[auto_1fr_auto] items-center gap-3 rounded-xl border border-border bg-surface p-3 shadow-1 sm:p-4">
            <Skeleton className="size-11 shrink-0 rounded-lg" />
            <span className="flex min-w-0 flex-col gap-1.5">
              <Skeleton className="h-4 w-48 max-w-full" />
              <Skeleton className="h-3.5 w-32" />
            </span>
            <Skeleton className="h-6 w-20 rounded-md" />
          </li>
        ))}
      </ul>
    </div>
  );
}
