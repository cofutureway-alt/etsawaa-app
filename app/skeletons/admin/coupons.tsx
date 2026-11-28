import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader } from "~/skeletons/parts";

/** Admin coupons (admin/coupons.tsx): PageHeader + count + new button, then
 *  DataTable's 7 columns (code/type/value/flags/used/actions/status) as rows
 *  with the mobile card list. */
export function AdminCouponsSkeleton() {
  return (
    <div aria-busy="true">
      <SkeletonPanelHeader actions={<Skeleton className="h-[30px] w-28" />} />
      <div className="mt-3 rounded-lg border border-border bg-surface shadow-1" aria-hidden="true">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
          <Skeleton className="h-[38px] w-full rounded-md sm:max-w-xs" />
          <Skeleton className="h-3.5 w-24" />
        </div>
        <ul className="divide-y divide-border md:hidden">
          {Array.from({ length: 5 }, (_, i) => (
            <li key={i} className="rounded-lg border-0 border-b border-border p-3 shadow-1 last:border-b-0">
              <div className="flex items-center justify-between gap-2">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-3.5 w-16" />
              </div>
              <Skeleton className="mt-1.5 h-3.5 w-40 max-w-full" />
            </li>
          ))}
        </ul>
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-max border-collapse text-start text-sm">
            <thead className="border-b border-border bg-surface-alt">
              <tr>
                {["w-28", "w-16", "w-20", "w-28", "w-16", "w-24", "w-20"].map((w, i) => (
                  <th key={i} className="px-4 py-3 text-start"><Skeleton className={`h-3.5 ${w}`} /></th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: 10 }, (_, r) => (
                <tr key={r} className="border-b border-border last:border-b-0">
                  <td className="px-4 py-3"><Skeleton className="h-4 w-32" /></td>
                  {["w-16", "w-16", "w-24", "w-12", "w-20"].map((w, j) => (
                    <td key={j} className="px-4 py-3"><Skeleton className={`h-3.5 ${w}`} /></td>
                  ))}
                  <td className="px-4 py-3"><Skeleton className="h-3.5 w-16" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
