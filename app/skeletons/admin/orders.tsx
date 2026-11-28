import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonKpis, SkeletonPanelHeader, SkeletonSearchAction } from "~/skeletons/parts";

/** Admin orders (admin/orders.tsx): PageHeader with the search action, 4+1
 *  KPI cards (sm:grid-cols-4, admin gets the revenue tile at lg:grid-cols-5),
 *  then the table card with the status tab strip, the 8-column table
 *  (checkbox + number + customer + status + payment + total + date + actions,
 *  min-w-[860px]) and the 20/page pager. */
export function AdminOrdersSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <SkeletonPanelHeader actions={<SkeletonSearchAction />} />
      <SkeletonKpis n={5} className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-5" />
      <div className="overflow-hidden rounded-lg border border-border bg-surface shadow-1" aria-hidden="true">
        <div className="flex gap-1 overflow-hidden border-b border-border bg-surface-alt px-3 pt-2">
          {Array.from({ length: 4 }, (_, i) => (
            <span key={i} className="flex items-center gap-2 border-b-2 border-transparent px-3.5 py-2.5">
              <Skeleton className={`h-5 ${["w-16", "w-16", "w-24", "w-24"][i]}`} />
              <Skeleton className="h-5 w-8 rounded-full" />
            </span>
          ))}
        </div>
        <table className="w-full min-w-[860px] text-start text-sm">
          <thead className="border-b border-border bg-surface-alt text-xs">
            <tr>
              {[
                { head: "w-6", cell: "size-4" },
                { head: "w-24", cell: "w-28" },
                { head: "w-32", cell: "w-40" },
                { head: "w-20", cell: "w-24" },
                { head: "w-24", cell: "w-28" },
                { head: "w-16", cell: "w-20" },
                { head: "w-24", cell: "w-28" },
                { head: "w-20", cell: "w-24", center: true },
              ].map((c, i) => (
                <th key={i} className={`px-3.5 py-3 text-start ${c.center ? "text-center" : ""}`}>
                  <Skeleton className={`h-3 ${c.head}`} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {Array.from({ length: 10 }, (_, r) => (
              <tr key={r}>
                <td className="px-3.5 py-3"><Skeleton className="size-4" /></td>
                <td className="px-3.5 py-3"><Skeleton className="h-3.5 w-28" /></td>
                <td className="px-3.5 py-3">
                  <span className="flex items-center gap-2">
                    <Skeleton className="size-7 shrink-0 rounded-full" />
                    <Skeleton className="h-3.5 w-32 max-w-[170px]" />
                  </span>
                </td>
                <td className="px-3.5 py-3"><Skeleton className="h-6 w-24 rounded-full" /></td>
                <td className="px-3.5 py-3">
                  <span className="flex flex-col gap-1"><Skeleton className="h-3 w-20" /><Skeleton className="h-2.5 w-14" /></span>
                </td>
                <td className="px-3.5 py-3"><Skeleton className="h-3.5 w-20" /></td>
                <td className="px-3.5 py-3"><Skeleton className="h-3.5 w-28" /></td>
                <td className="px-3.5 py-3 text-center"><Skeleton className="h-3.5 w-16" /></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mb-1 mt-5 flex items-center justify-center gap-1.5">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="size-10 rounded-md" />
          ))}
        </div>
      </div>
    </div>
  );
}
