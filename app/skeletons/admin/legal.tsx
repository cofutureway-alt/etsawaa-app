import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader } from "~/skeletons/parts";

/** Admin legal (admin/legal.tsx, id admin-legal): PageHeader, the lg:2
 *  document cards (version rows), then the acceptance register with kind nav,
 *  search and the 6-column table (min-w-[720px]). */
export function AdminLegalSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <SkeletonPanelHeader count={false} />
      <div className="grid gap-4 lg:grid-cols-2" aria-hidden="true">
        {Array.from({ length: 2 }, (_, k) => (
          <section key={k} className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 shadow-1">
            <div className="flex items-center justify-between gap-2">
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-[30px] w-20 rounded-md" />
            </div>
            {Array.from({ length: 2 }, (_, i) => (
              <div key={i} className="rounded-md border border-border p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-3.5 w-32" />
                </div>
              </div>
            ))}
          </section>
        ))}
      </div>
      <section aria-hidden="true" className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 shadow-1">
        <Skeleton className="h-5 w-48" />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-1.5">
            {Array.from({ length: 3 }, (_, i) => (
              <Skeleton key={i} className="h-8 w-24 rounded-md" />
            ))}
          </div>
          <Skeleton className="h-[38px] w-56 rounded-md" />
        </div>
        <table className="w-full min-w-[720px] text-sm">
          <thead className="bg-surface-tint text-xs">
            <tr>
              {["w-32", "w-16", "w-28", "w-20", "w-24", "w-24"].map((w, i) => (
                <th key={i} className="p-2.5 text-start"><Skeleton className={`h-3 ${w}`} /></th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {Array.from({ length: 8 }, (_, r) => (
              <tr key={r}>
                {["w-36", "w-12", "w-32", "w-16", "w-28", "w-28"].map((w, j) => (
                  <td key={j} className="p-2.5"><Skeleton className={`h-3.5 ${w}`} /></td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
