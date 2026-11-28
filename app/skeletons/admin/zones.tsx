import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader } from "~/skeletons/parts";

/** Admin shipping zones (admin/zones.tsx): PageHeader + import button, the
 *  create strip, the 5-column governorate table (inline-edit rows), then the
 *  areas list (which swaps to ListSkeleton while its filters load). */
export function AdminZonesSkeleton() {
  return (
    <div aria-busy="true">
      <SkeletonPanelHeader actions={<Skeleton className="h-[30px] w-28 rounded-md" />} />
      <section className="mt-3" aria-hidden="true">
        <Skeleton className="h-5 w-40" />
        <div className="mt-2 flex flex-wrap items-end gap-2 rounded-md border border-border bg-surface-tint p-3">
          {["w-16", "w-32", "w-32", "w-24"].map((w, i) => (
            <Skeleton key={i} className={`h-[38px] ${w} rounded-md`} />
          ))}
          <Skeleton className="h-[38px] w-20 rounded-md" />
        </div>
        <div className="mt-2 overflow-x-auto rounded-md border border-border">
          <table className="w-full text-sm">
            <thead className="bg-surface-tint text-xs">
              <tr>
                {["w-24", "w-32", "w-20", "w-16", "w-20"].map((w, i) => (
                  <th key={i} className="p-2 text-start"><Skeleton className={`h-3 ${w}`} /></th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: 8 }, (_, r) => (
                <tr key={r} className="border-t border-border/60">
                  {["w-24", "w-28", "w-20", "w-14", "w-16"].map((w, j) => (
                    <td key={j} className="p-2"><Skeleton className={`h-[38px] ${w} rounded-md`} /></td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="mt-5" aria-hidden="true">
        <Skeleton className="h-5 w-32" />
        <ul className="mt-2 flex flex-col divide-y divide-border rounded-md border border-border bg-surface">
          {Array.from({ length: 8 }, (_, i) => (
            <li key={i} className="flex flex-wrap items-center gap-2 p-2.5">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-[38px] w-24 rounded-md" />
              <Skeleton className="h-[38px] w-16 rounded-md" />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
