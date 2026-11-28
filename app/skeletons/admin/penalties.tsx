import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader } from "~/skeletons/parts";

/** Admin penalties (admin/penalties.tsx): PageHeader + count + new rule, 4
 *  KPI tiles (2/2/4 cols), then the two 6-column tables (min-w-[760px], th
 *  px-4 py-3): the rules and their applications. */
export function AdminPenaltiesSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <SkeletonPanelHeader actions={<Skeleton className="h-[30px] w-36" />} />
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-hidden="true">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="rounded-lg border border-border bg-surface p-4 shadow-1">
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="mt-1.5 h-6 w-14" />
          </div>
        ))}
      </dl>
      {["w-32", "w-40"].map((titleW, t) => (
        <section key={t} className="overflow-hidden rounded-lg border border-border bg-surface shadow-1" aria-hidden="true">
          <div className="px-4 py-3"><Skeleton className={`h-5 ${titleW}`} /></div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="bg-surface-tint/40">
                <tr>
                  {["w-36", "w-20", "w-20", "w-24", "w-16", "w-24"].map((w, i) => (
                    <th key={i} className="px-4 py-3 text-start"><Skeleton className={`h-3 ${w}`} /></th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {Array.from({ length: t === 0 ? 4 : 8 }, (_, r) => (
                  <tr key={r}>
                    {["w-44", "w-16", "w-20", "w-28", "w-12", "w-24"].map((w, j) => (
                      <td key={j} className="px-4 py-3"><Skeleton className={`h-3.5 ${w}`} /></td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  );
}
