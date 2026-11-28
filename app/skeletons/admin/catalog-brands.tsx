import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader, SkeletonPagination } from "~/skeletons/parts";

/** Admin brands (admin/catalog/brands.tsx): PageHeader + add link, the filter
 *  card (h-10 search + 3 selects), then the 6-column table (min-w-[880px],
 *  h-11 w-16 logos, th/td px-4 py-2.5) and the pager. */
export function AdminCatalogBrandsSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <SkeletonPanelHeader actions={<Skeleton className="h-[38px] w-32 rounded-md" />} />
      <div
        aria-hidden="true"
        className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-3 shadow-1 lg:flex-row lg:items-center"
      >
        <Skeleton className="h-10 w-full rounded-md lg:flex-1" />
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:flex">
          {["w-full lg:w-44", "w-full lg:w-40", "w-full lg:w-40"].map((w, i) => (
            <Skeleton key={i} className={`h-10 rounded-md ${w}`} />
          ))}
        </div>
      </div>
      <Skeleton className="h-3.5 w-20" aria-hidden="true" />
      <div aria-hidden="true" className="overflow-hidden rounded-lg border border-border bg-surface shadow-1">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[880px] text-start text-sm">
            <thead className="bg-surface-tint/50 text-2xs">
              <tr>
                {[
                  { head: "w-16", cell: "h-11 w-16 rounded-md" },
                  { head: "w-32", cell: "w-44" },
                  { head: "w-24", cell: "w-32" },
                  { head: "w-16", cell: "w-16" },
                  { head: "w-20", cell: "w-20" },
                  { head: "w-20", cell: "w-24", center: true },
                ].map((c, i) => (
                  <th key={i} className={`px-4 py-2.5 text-start ${c.center ? "text-center" : ""}`}>
                    <Skeleton className={`h-3 ${c.head}`} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {Array.from({ length: 10 }, (_, r) => (
                <tr key={r}>
                  <td className="px-4 py-2.5"><Skeleton className="h-11 w-16 rounded-md" /></td>
                  <td className="px-4 py-2.5"><Skeleton className="h-4 w-44 max-w-full" /></td>
                  {["w-28", "w-14", "w-16"].map((w, j) => (
                    <td key={j} className="px-4 py-2.5"><Skeleton className={`h-3.5 ${w}`} /></td>
                  ))}
                  <td className="px-4 py-2.5 text-center"><Skeleton className="h-3.5 w-16" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <SkeletonPagination />
      </div>
    </div>
  );
}
