import { Skeleton } from "~/components/ui/Skeleton";

/** Admin dashboard (admin/dashboard.tsx): bespoke header + period pills, the
 *  work queue (2/4 cols), glance tiles (2/4/8), period KPIs (2/2/4), the
 *  three-panel chart row (h-48 bars), recent orders table (5 cols,
 *  min-w-[520px]) and catalog mini-stats. */
export function AdminDashboardSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between" aria-hidden="true">
        <span className="flex flex-col gap-1.5">
          <Skeleton className="h-7 w-48" />
          <Skeleton className="h-4 w-72 max-w-full" />
        </span>
        <div className="flex w-full rounded-lg border border-border bg-surface p-1 shadow-1 sm:w-auto">
          {["w-20", "w-20", "w-24", "w-20"].map((w, i) => (
            <Skeleton key={i} className={`h-8 ${w} rounded-md sm:mx-0.5`} />
          ))}
        </div>
      </header>
      <section className="flex flex-col gap-3" aria-hidden="true">
        <Skeleton className="h-5 w-32" />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="flex items-center gap-3 rounded-lg border border-border bg-surface p-3.5 shadow-1">
              <Skeleton className="size-10 shrink-0 rounded-lg" />
              <span className="flex min-w-0 flex-col gap-1">
                <Skeleton className="h-6 w-10" />
                <Skeleton className="h-3.5 w-16 max-w-full" />
              </span>
            </div>
          ))}
        </div>
        <div className="rounded-lg border border-border bg-surface shadow-1">
          <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-3.5 w-16" />
          </div>
          <div className="grid grid-cols-1 divide-y divide-border sm:grid-cols-2 sm:divide-y-0">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="flex items-center gap-3 border-b border-border px-4 py-2.5 sm:border-e sm:last:border-e-0">
                <Skeleton className="size-10 shrink-0 rounded-md" />
                <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <Skeleton className="h-4 w-3/4 max-w-full" />
                  <Skeleton className="h-3.5 w-16" />
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-8" aria-hidden="true">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="flex min-w-0 flex-col gap-1 rounded-lg border border-border bg-surface p-3 shadow-1">
            <Skeleton className="h-3 w-14" />
            <Skeleton className="h-5 w-10" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-hidden="true">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-4 shadow-1">
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="h-7 w-16" />
            <Skeleton className="h-3 w-20 max-w-full" />
          </div>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-3" aria-hidden="true">
        <div className="flex flex-col rounded-lg border border-border bg-surface shadow-1">
          <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-3.5 w-14" />
          </div>
          <div className="p-4">
            <div className="flex h-48 items-end gap-[2px]">
              {[40, 62, 30, 78, 55, 68, 36, 82, 58, 70, 44, 88].map((h, i) => (
                <span
                  key={i}
                  aria-hidden="true"
                  style={{ height: `${h}%` }}
                  className="block w-full animate-pulse rounded-t bg-border motion-reduce:animate-none"
                />
              ))}
            </div>
          </div>
        </div>
        <div className="flex flex-col rounded-lg border border-border bg-surface shadow-1">
          <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
            <Skeleton className="h-4 w-32" />
          </div>
          <div className="flex flex-col gap-2.5 p-4">
            {Array.from({ length: 5 }, (_, i) => (
              <span key={i} className="flex flex-col gap-1">
                <span className="flex justify-between"><Skeleton className="h-3.5 w-24" /><Skeleton className="h-3.5 w-10" /></span>
                <Skeleton className="h-1.5 w-full rounded-full" />
              </span>
            ))}
          </div>
        </div>
        <div className="flex flex-col rounded-lg border border-border bg-surface shadow-1">
          <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
            <Skeleton className="h-4 w-28" />
          </div>
          <div className="flex flex-col gap-2.5 p-4">
            {Array.from({ length: 4 }, (_, i) => (
              <span key={i} className="flex flex-col gap-1">
                <span className="flex justify-between"><Skeleton className="h-3.5 w-24" /><Skeleton className="h-3.5 w-10" /></span>
                <Skeleton className="h-2 w-full rounded-full" />
              </span>
            ))}
          </div>
        </div>
      </div>
      <div className="flex flex-col rounded-lg border border-border bg-surface shadow-1" aria-hidden="true">
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
          <Skeleton className="h-4 w-36" />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-sm">
            <thead className="border-b border-border bg-surface-tint/50">
              <tr>
                {["w-24", "w-36", "w-16", "w-20", "w-16"].map((w, i) => (
                  <th key={i} className="px-4 py-2 text-start"><Skeleton className={`h-3 ${w}`} /></th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {Array.from({ length: 5 }, (_, r) => (
                <tr key={r}>
                  {["w-28", "w-44", "w-12", "w-20", "w-16"].map((w, j) => (
                    <td key={j} className="px-4 py-2.5"><Skeleton className={`h-3.5 ${w}`} /></td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3" aria-hidden="true">
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="rounded-lg border border-border bg-surface p-3 shadow-1">
            <Skeleton className="h-3.5 w-20" />
            <Skeleton className="mt-1 h-5 w-12" />
          </div>
        ))}
      </div>
    </div>
  );
}
