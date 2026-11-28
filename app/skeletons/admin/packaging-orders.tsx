import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonKpis, SkeletonPanelHeader, SkeletonTabs } from "~/skeletons/parts";

/** Admin packaging operations (admin/packaging-orders.tsx, id
 *  admin-packaging-orders): PageHeader + catalog link, 4 KPI tiles, the tab
 *  nav, then the 7-column orders table (min-w-[680px], th p-2.5). */
export function AdminPackagingOrdersSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <SkeletonPanelHeader actions={<Skeleton className="h-[38px] w-36 rounded-md" />} />
      <SkeletonKpis n={4} className="grid grid-cols-2 gap-3 lg:grid-cols-4" />
      <SkeletonTabs widths={["w-28", "w-24", "w-28", "w-24"]} />
      <div className="flex flex-wrap gap-1" aria-hidden="true">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-8 w-24 rounded-full" />
        ))}
      </div>
      <div aria-hidden="true" className="overflow-x-auto rounded-lg border border-border bg-surface shadow-1">
        <table className="w-full min-w-[680px] text-sm">
          <thead className="bg-surface-tint text-xs">
            <tr>
              {["w-20", "w-28", "w-24", "w-16", "w-20", "w-20", "w-24"].map((w, i) => (
                <th key={i} className="p-2.5 text-start"><Skeleton className={`h-3 ${w}`} /></th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {Array.from({ length: 8 }, (_, r) => (
              <tr key={r}>
                {["w-24", "w-32", "w-20", "w-12", "w-16", "w-16", "w-24"].map((w, j) => (
                  <td key={j} className="p-2.5"><Skeleton className={`h-3.5 ${w}`} /></td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
