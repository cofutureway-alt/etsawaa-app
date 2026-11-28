import { Skeleton } from "~/components/ui/Skeleton";

/** Admin vendor detail (admin/vendors_.$id.tsx, id admin-vendor-detail): the
 *  custom header (size-14 logo, h1, badges, edit button), the 4-tile stats
 *  strip (2/4 cols), the facts card (dl sm:grid-cols-2), the 3-column
 *  wallet/penalties/ads row (lg:grid-cols-3) and the recent-orders table
 *  (5 cols, th p-2.5). */
export function AdminVendorDetailSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <div className="flex flex-wrap items-center justify-between gap-3" aria-hidden="true">
        <span className="flex items-center gap-3">
          <Skeleton className="size-14 shrink-0 rounded-lg" />
          <span className="flex flex-col gap-1.5">
            <Skeleton className="h-6 w-48" />
            <Skeleton className="h-5 w-32 rounded-full" />
          </span>
        </span>
        <Skeleton className="h-[38px] w-32 rounded-md" />
      </div>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-hidden="true">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="rounded-md border border-border bg-surface p-3">
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="mt-1 h-6 w-16" />
          </div>
        ))}
      </dl>
      <section aria-hidden="true" className="rounded-md border border-border bg-surface p-4">
        <Skeleton className="h-5 w-40" />
        <dl className="mt-3 grid gap-x-6 gap-y-2.5 sm:grid-cols-2">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="flex justify-between gap-3">
              <Skeleton className="h-3.5 w-28" />
              <Skeleton className="h-3.5 w-44 max-w-full" />
            </div>
          ))}
        </dl>
      </section>
      <div className="grid gap-4 lg:grid-cols-3" aria-hidden="true">
        {Array.from({ length: 3 }, (_, c) => (
          <section key={c} className="rounded-md border border-border bg-surface p-4">
            <Skeleton className="h-5 w-32" />
            <div className="mt-3 flex flex-col gap-2">
              {Array.from({ length: 3 }, (_, i) => (
                <div key={i} className="flex justify-between gap-3">
                  <Skeleton className="h-3.5 w-24" />
                  <Skeleton className="h-3.5 w-20" />
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
      <section aria-hidden="true" className="rounded-md border border-border bg-surface">
        <div className="px-4 py-3"><Skeleton className="h-5 w-36" /></div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-surface-tint">
              <tr>
                {["w-24", "w-28", "w-16", "w-20", "w-20"].map((w, i) => (
                  <th key={i} className="p-2.5 text-start"><Skeleton className={`h-3 ${w}`} /></th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: 6 }, (_, r) => (
                <tr key={r} className="border-t border-border">
                  {["w-28", "w-32", "w-12", "w-16", "w-16"].map((w, j) => (
                    <td key={j} className="p-2.5"><Skeleton className={`h-3.5 ${w}`} /></td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
