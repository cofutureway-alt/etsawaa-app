import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader, SkeletonTabs } from "~/skeletons/parts";

/** Admin vendors (admin/vendors.tsx): PageHeader + pending count, the status
 *  tab strip, then DataTable's 3 columns rendered as store cards (size-14
 *  logo, badges, the 2-col action grid) on mobile / table rows on md+. */
export function AdminVendorsSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <SkeletonPanelHeader count={false} />
      <SkeletonTabs widths={["w-24", "w-24", "w-28", "w-28", "w-20"]} />
      <div className="rounded-lg border border-border bg-surface shadow-1" aria-hidden="true">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
          <Skeleton className="h-[38px] w-full rounded-md sm:max-w-xs" />
          <Skeleton className="h-3.5 w-24" />
        </div>
        <ul className="divide-y divide-border md:hidden">
          {Array.from({ length: 6 }, (_, i) => (
            <li key={i} className="p-3">
              <article className="overflow-hidden rounded-xl border border-border bg-surface shadow-1">
                <div className="flex items-center gap-3 p-3">
                  <Skeleton className="size-14 shrink-0 rounded-lg" />
                  <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <Skeleton className="h-4 w-40 max-w-full" />
                    <Skeleton className="h-3.5 w-24" />
                  </span>
                  <Skeleton className="h-6 w-20 rounded-full" />
                </div>
                <div className="grid grid-cols-2 gap-2 p-3 pt-0">
                  <Skeleton className="h-9 rounded-md" />
                  <Skeleton className="h-9 rounded-md" />
                </div>
              </article>
            </li>
          ))}
        </ul>
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-max border-collapse text-start text-sm">
            <thead className="border-b border-border bg-surface-alt">
              <tr>
                {["w-44", "w-24", "w-32"].map((w, i) => (
                  <th key={i} className="px-4 py-3 text-start"><Skeleton className={`h-3.5 ${w}`} /></th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: 10 }, (_, r) => (
                <tr key={r} className="border-b border-border last:border-b-0">
                  <td className="px-4 py-3">
                    <span className="flex items-center gap-3">
                      <Skeleton className="size-11 shrink-0 rounded-lg" />
                      <span className="flex flex-col gap-1"><Skeleton className="h-3.5 w-36" /><Skeleton className="h-3 w-20" /></span>
                    </span>
                  </td>
                  <td className="px-4 py-3"><Skeleton className="h-6 w-24 rounded-full" /></td>
                  <td className="px-4 py-3"><Skeleton className="h-3.5 w-28" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
