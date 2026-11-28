import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonTabs } from "~/skeletons/parts";

/** Admin withdrawals (admin/withdrawals.tsx): custom header + CSV link, the
 *  4 tinted-top KPI tiles (2/4 cols), the status tab strip, then the 7-column
 *  table (th p-2) on md+ / request cards on phones, and the pager. */
export function AdminWithdrawalsSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <div className="flex flex-wrap items-center justify-between gap-3" aria-hidden="true">
        <span className="flex flex-col gap-1">
          <span className="flex items-center gap-2"><Skeleton className="h-7 w-44" /><Skeleton className="h-6 w-10 rounded-full" /></span>
          <Skeleton className="h-3.5 w-64 max-w-full" />
        </span>
        <Skeleton className="h-[38px] w-24 rounded-md" />
      </div>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-hidden="true">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="rounded-lg border border-border border-t-[3px] border-t-border bg-surface p-4 shadow-1">
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="mt-1.5 h-7 w-20" />
          </div>
        ))}
      </dl>
      <SkeletonTabs widths={["w-24", "w-28", "w-28", "w-20"]} />
      <div className="hidden overflow-x-auto md:block" aria-hidden="true">
        <table className="w-full text-sm">
          <thead className="bg-surface-tint/50 text-xs">
            <tr>
              {["w-32", "w-20", "w-28", "w-32", "w-28", "w-20", "w-20"].map((w, i) => (
                <th key={i} className="p-2 text-start"><Skeleton className={`h-3 ${w}`} /></th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {Array.from({ length: 10 }, (_, r) => (
              <tr key={r}>
                <td className="p-2">
                  <span className="flex items-center gap-2.5">
                    <Skeleton className="size-8 shrink-0 rounded-full" />
                    <Skeleton className="h-3.5 w-28 max-w-full" />
                  </span>
                </td>
                {["w-16", "w-24", "w-28", "w-24", "w-16", "w-20"].map((w, j) => (
                  <td key={j} className="p-2"><Skeleton className={`h-3.5 ${w}`} /></td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="mt-3 flex flex-col gap-3 md:hidden" aria-hidden="true">
        {Array.from({ length: 3 }, (_, i) => (
          <li key={i} className="rounded-md border border-border bg-surface p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Skeleton className="h-3.5 w-32" />
              <Skeleton className="h-3.5 w-16" />
            </div>
            <Skeleton className="mt-2 h-3.5 w-40 max-w-full" />
          </li>
        ))}
      </ul>
    </div>
  );
}
