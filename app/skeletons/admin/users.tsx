import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader, SkeletonPagination } from "~/skeletons/parts";

/** Admin users (admin/users.tsx): PageHeader (roles link + add staff), the
 *  6-tile role filter strip (2/3/6 cols, p-3.5 with size-10 discs), then the
 *  table card: min-h-16 toolbar with the search field, the 7-column table
 *  (min-w-[860px], th px-4 py-2.5 / td px-4 py-3), mobile cards and pager. */
export function AdminUsersSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <SkeletonPanelHeader
        actions={
          <>
            <Skeleton className="h-[38px] w-24 rounded-md" />
            <Skeleton className="h-[30px] w-28" />
          </>
        }
      />
      <nav className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6" aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="flex items-center gap-3 rounded-lg border border-border bg-surface p-3.5 shadow-1">
            <Skeleton className="size-10 shrink-0 rounded-lg" />
            <span className="flex min-w-0 flex-col gap-1">
              <Skeleton className="h-5 w-10" />
              <Skeleton className="h-3.5 w-14 max-w-full" />
            </span>
          </div>
        ))}
      </nav>
      <section className="overflow-hidden rounded-lg border border-border bg-surface shadow-1" aria-hidden="true">
        <div className="flex min-h-16 flex-wrap items-center gap-3 border-b border-border px-4 py-3">
          <Skeleton className="h-[38px] min-w-0 flex-1 rounded-md sm:max-w-sm" />
          <Skeleton className="ms-auto h-3.5 w-16" />
        </div>
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[860px] text-start text-sm">
            <thead className="bg-surface-tint/50 text-2xs">
              <tr>
                {[
                  { head: "w-10", cell: "size-4" },
                  { head: "w-40", cell: "w-48" },
                  { head: "w-20", cell: "w-20" },
                  { head: "w-24", cell: "w-28" },
                  { head: "w-20", cell: "w-24" },
                  { head: "w-24", cell: "w-24" },
                  { head: "w-16", cell: "w-20", center: true },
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
                  <td className="px-4 py-3"><Skeleton className="size-4" /></td>
                  <td className="px-4 py-3">
                    <span className="flex items-center gap-2.5">
                      <Skeleton className="size-9 shrink-0 rounded-full" />
                      <span className="flex flex-col gap-1"><Skeleton className="h-3.5 w-28" /><Skeleton className="h-3 w-20" /></span>
                    </span>
                  </td>
                  {["w-20", "w-24", "w-20", "w-24"].map((w, j) => (
                    <td key={j} className="px-4 py-3"><Skeleton className={`h-3.5 ${w}`} /></td>
                  ))}
                  <td className="px-4 py-3 text-center"><Skeleton className="h-3.5 w-14" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ul className="divide-y divide-border md:hidden">
          {Array.from({ length: 4 }, (_, i) => (
            <li key={i} className="flex flex-col gap-3 p-4">
              <span className="flex items-center gap-2.5">
                <Skeleton className="size-9 shrink-0 rounded-full" />
                <span className="flex flex-col gap-1"><Skeleton className="h-3.5 w-32" /><Skeleton className="h-3 w-20" /></span>
              </span>
              <Skeleton className="h-3.5 w-24" />
            </li>
          ))}
        </ul>
        <SkeletonPagination />
      </section>
    </div>
  );
}
