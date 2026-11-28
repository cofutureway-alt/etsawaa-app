import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader } from "~/skeletons/parts";

/** Vendor packaging order (vendor/packaging-order.tsx, id
 *  vendor-packaging-order): PageHeader + status badges, placed banner, then
 *  the lg:grid-cols-12 PackagingOrderView — 5-column items table
 *  (min-w-[520px]) and returns/history on the left, payment/actions aside. */
export function VendorPackagingOrderSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <SkeletonPanelHeader count={false} actions={<Skeleton className="h-4 w-24" />} />
      <Skeleton className="h-11 w-full rounded-md" aria-hidden="true" />
      <div className="grid items-start gap-4 lg:grid-cols-12">
        <div className="flex flex-col gap-4 lg:col-span-8">
          <div aria-hidden="true" className="rounded-lg border border-border bg-surface shadow-1">
            <div className="border-b border-border p-4"><Skeleton className="h-5 w-40" /></div>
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
          <div aria-hidden="true" className="rounded-lg border border-border bg-surface shadow-1">
            <div className="border-b border-border p-4"><Skeleton className="h-5 w-28" /></div>
            <ol className="flex flex-col gap-1.5 p-4">
              {Array.from({ length: 4 }, (_, i) => (
                <li key={i} className="flex gap-3">
                  <Skeleton className="h-3.5 w-28 shrink-0" />
                  <Skeleton className="h-3.5 w-3/4 max-w-full" />
                </li>
              ))}
            </ol>
          </div>
        </div>
        <div className="flex flex-col gap-4 lg:col-span-4" aria-hidden="true">
          {Array.from({ length: 2 }, (_, c) => (
            <div key={c} className="rounded-lg border border-border bg-surface shadow-1">
              <div className="border-b border-border p-4"><Skeleton className="h-5 w-28" /></div>
              <div className="flex flex-col gap-2.5 p-4">
                {Array.from({ length: 4 }, (_, i) => (
                  <div key={i} className="flex justify-between gap-3">
                    <Skeleton className="h-4 w-24" />
                    <Skeleton className="h-4 w-28" />
                  </div>
                ))}
                {c === 0 ? Array.from({ length: 2 }, (_, i) => (
                  <Skeleton key={`b${i}`} className="h-10 w-full rounded-md" />
                )) : null}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
