import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader, SkeletonPagination } from "~/skeletons/parts";

/** Admin products (admin/products.tsx): PageHeader + add link, the status
 *  pill row, the filter form grid (search + 3 selects + buttons), then the
 *  table card: min-h-12 toolbar, the 9-column table (min-w-[1040px], 56px
 *  thumbs), mobile cards and the pager. */
export function AdminProductsSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <SkeletonPanelHeader actions={<Skeleton className="h-10 w-36 rounded-md" />} />
      <nav className="-mx-1 flex gap-1.5 overflow-hidden px-1" aria-hidden="true">
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className={`h-[38px] shrink-0 rounded-full ${["w-24", "w-28", "w-24", "w-28", "w-20"][i]}`} />
        ))}
      </nav>
      <div
        aria-hidden="true"
        className="grid gap-2.5 rounded-lg border border-border bg-surface p-3 shadow-1 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))_auto]"
      >
        <Skeleton className="h-10 w-full rounded-md" />
        <Skeleton className="h-10 w-full rounded-md" />
        <Skeleton className="h-10 w-full rounded-md" />
        <Skeleton className="h-10 w-full rounded-md" />
        <span className="flex gap-2">
          <Skeleton className="h-10 flex-1 rounded-md" />
          <Skeleton className="h-10 w-20 rounded-md" />
        </span>
      </div>
      <section className="overflow-hidden rounded-lg border border-border bg-surface shadow-1" aria-hidden="true">
        <div className="flex min-h-12 flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2">
          <Skeleton className="h-3.5 w-24" />
          <Skeleton className="h-3.5 w-32" />
        </div>
        <div className="hidden overflow-x-auto lg:block">
          <table className="w-full min-w-[1040px] text-sm">
            <thead className="bg-surface-tint/60 text-xs">
              <tr>
                {[
                  { head: "w-10", cell: "size-4" },
                  { head: "w-20", cell: "size-14 rounded-md" },
                  { head: "w-28", cell: "w-36" },
                  { head: "w-24", cell: "w-32" },
                  { head: "w-20", cell: "w-24" },
                  { head: "w-16", cell: "w-14" },
                  { head: "w-16", cell: "w-20" },
                  { head: "w-20", cell: "w-24" },
                  { head: "w-16", cell: "w-16", center: true },
                ].map((c, i) => (
                  <th key={i} className={`px-3 py-2.5 text-start ${c.center ? "text-center" : ""}`}>
                    <Skeleton className={`h-3 ${c.head}`} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {Array.from({ length: 10 }, (_, r) => (
                <tr key={r}>
                  <td className="px-3 py-3"><Skeleton className="size-4" /></td>
                  <td className="py-3"><Skeleton className="size-14 rounded-md" /></td>
                  <td className="py-3"><Skeleton className="h-4 w-56 max-w-full" /></td>
                  {["w-28", "w-20", "w-12", "w-16", "w-20"].map((w, j) => (
                    <td key={j} className="py-3"><Skeleton className={`h-3.5 ${w}`} /></td>
                  ))}
                  <td className="py-3 text-center"><Skeleton className="h-3.5 w-12" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ul className="divide-y divide-border lg:hidden">
          {Array.from({ length: 4 }, (_, i) => (
            <li key={i} className="flex gap-3 p-3">
              <Skeleton className="size-[72px] shrink-0 rounded-md" />
              <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-3.5 w-1/2" />
                <Skeleton className="h-3.5 w-20" />
              </span>
            </li>
          ))}
        </ul>
        <div className="border-t border-border px-4 py-3"><SkeletonPagination /></div>
      </section>
    </div>
  );
}
