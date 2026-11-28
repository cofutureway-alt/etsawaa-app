import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader } from "~/skeletons/parts";

/** Admin reports (admin/reports.tsx): PageHeader with the 30-day badge, the
 *  6-tile period KPI strip (2/3/6 cols), the 30-bar h-36 daily chart, the 4
 *  earnings tiles (2/4 cols) and the audit DataTable (4 cols). */
export function AdminReportsSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true">
      <SkeletonPanelHeader
        count={false}
        actions={<Skeleton className="h-6 w-32 rounded-full" />}
      />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6" aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="rounded-lg border border-border bg-surface p-4 shadow-1">
            <Skeleton className="h-3.5 w-20" />
            <Skeleton className="mt-1.5 h-6 w-16" />
          </div>
        ))}
      </div>
      <div className="rounded-lg border border-border bg-surface shadow-1" aria-hidden="true">
        <div className="border-b border-border px-4 py-3"><Skeleton className="h-5 w-40" /></div>
        <div className="p-4">
          <div className="flex h-36 items-end gap-1 px-2 pb-2 pt-4">
            {[42, 58, 30, 70, 55, 82, 38, 66, 48, 75, 62, 88, 34, 60, 52, 78, 45, 68, 58, 84, 40, 64, 72, 56, 90, 48, 62, 76, 54, 80].map((h, i) => (
              <span
                key={i}
                aria-hidden="true"
                style={{ height: `${h}%` }}
                className="block w-full animate-pulse rounded-t bg-border motion-reduce:animate-none"
              />
            ))}
          </div>
          <div className="flex justify-between border-t border-border/40 pt-2">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-3 w-8" />
            ))}
          </div>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4" aria-hidden="true">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="rounded-lg border border-border bg-surface p-4 shadow-1">
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="mt-1.5 h-6 w-20" />
          </div>
        ))}
      </div>
      <div className="rounded-lg border border-border bg-surface shadow-1" aria-hidden="true">
        <div className="border-b border-border px-4 py-3"><Skeleton className="h-5 w-36" /></div>
        <table className="w-full text-sm">
          <thead className="border-b border-border bg-surface-tint/50">
            <tr>
              {["w-28", "w-24", "w-32", "w-24"].map((w, i) => (
                <th key={i} className="px-4 py-2.5 text-start"><Skeleton className={`h-3 ${w}`} /></th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {Array.from({ length: 8 }, (_, r) => (
              <tr key={r}>
                {["w-36", "w-28", "w-40", "w-28"].map((w, j) => (
                  <td key={j} className="px-4 py-2.5"><Skeleton className={`h-3.5 ${w}`} /></td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
