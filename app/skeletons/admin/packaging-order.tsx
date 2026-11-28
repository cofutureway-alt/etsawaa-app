import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader } from "~/skeletons/parts";

/** Admin packaging order (admin/packaging-order.tsx, id admin-packaging-order):
 *  PageHeader + status badges, then the lg:grid-cols-12 PackagingOrderView —
 *  the items table (min-w-[520px], 5 cols) and returns/timeline on the left
 *  (8 cols), details + actions on the right (4 cols). */
export function AdminPackagingOrderSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <SkeletonPanelHeader count={false} actions={<Skeleton className="h-4 w-24" />} />
      <div className="grid items-start gap-4 lg:grid-cols-12">
        <div className="flex flex-col gap-4 lg:col-span-8">
          <div aria-hidden="true" className="rounded-lg border border-border bg-surface shadow-1">
            <div className="border-b border-border p-4"><Skeleton className="h-5 w-40" /></div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-sm">
                <thead className="bg-surface-tint text-xs">
                  <tr>
                    {["w-32", "w-16", "w-12", "w-16", "w-20"].map((w, i) => (
                      <th key={i} className="p-2.5 text-start"><Skeleton className={`h-3 ${w}`} /></th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {Array.from({ length: 4 }, (_, r) => (
                    <tr key={r}>
                      <td className="p-2.5"><Skeleton className="h-4 w-36 max-w-full" /></td>
                      {["w-12", "w-8", "w-14", "w-16"].map((w, j) => (
                        <td key={j} className="p-2.5"><Skeleton className={`h-3.5 ${w}`} /></td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div aria-hidden="true" className="rounded-lg border border-border bg-surface shadow-1">
            <div className="border-b border-border p-4"><Skeleton className="h-5 w-32" /></div>
            <div className="flex flex-col gap-3 p-4">
              {Array.from({ length: 2 }, (_, i) => (
                <div key={i} className="rounded-lg border border-border p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Skeleton className="h-4 w-28" />
                    <Skeleton className="h-5 w-20 rounded-md" />
                    <Skeleton className="ms-auto h-3.5 w-24" />
                  </div>
                  <Skeleton className="mt-1.5 h-3.5 w-48" />
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="flex flex-col gap-4 lg:col-span-4" aria-hidden="true">
          <div className="rounded-lg border border-border bg-surface shadow-1">
            <div className="border-b border-border p-4"><Skeleton className="h-5 w-28" /></div>
            <div className="flex flex-col gap-2.5 p-4">
              {Array.from({ length: 5 }, (_, i) => (
                <div key={i} className="flex justify-between gap-3">
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-4 w-28" />
                </div>
              ))}
            </div>
          </div>
          <div className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-4 shadow-1">
            {Array.from({ length: 3 }, (_, i) => (
              <Skeleton key={i} className="h-10 w-full rounded-md" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
