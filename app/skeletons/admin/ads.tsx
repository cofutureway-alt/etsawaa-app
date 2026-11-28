import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonKpis, SkeletonPanelHeader, SkeletonTabs } from "~/skeletons/parts";

/** Admin ads (admin/ads.tsx): PageHeader + new-package button, 4 KPI tiles
 *  (rounded-xl p-4), the pill tab nav, then the in-review order card list and
 *  the 7-column campaigns table (min-w-[720px]). */
export function AdsSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <SkeletonPanelHeader actions={<Skeleton className="h-[38px] w-36 rounded-md" />} />
      <SkeletonKpis n={4} className="grid grid-cols-2 gap-3 lg:grid-cols-4" />
      <SkeletonTabs widths={["w-32", "w-36", "w-28"]} />
      <ul className="flex flex-col gap-3" aria-hidden="true">
        {Array.from({ length: 3 }, (_, i) => (
          <li key={i} className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4 shadow-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Skeleton className="h-5 w-44" />
              <Skeleton className="h-6 w-24 rounded-md" />
            </div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 3 }, (_, j) => (
                <div key={j} className="rounded-md border border-border p-2.5">
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="mt-1.5 h-3.5 w-16" />
                </div>
              ))}
            </div>
          </li>
        ))}
      </ul>
      <div aria-hidden="true" className="overflow-x-auto rounded-xl border border-border bg-surface shadow-1">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="bg-surface-tint/50 text-xs">
            <tr>
              {["w-24", "w-32", "w-20", "w-20", "w-24", "w-16", "w-24"].map((w, i) => (
                <th key={i} className="px-3 py-2.5 text-start"><Skeleton className={`h-3 ${w}`} /></th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {Array.from({ length: 8 }, (_, r) => (
              <tr key={r}>
                {["w-28", "w-40", "w-16", "w-16", "w-20", "w-12", "w-20"].map((w, j) => (
                  <td key={j} className="px-3 py-2.5"><Skeleton className={`h-3.5 ${w}`} /></td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
