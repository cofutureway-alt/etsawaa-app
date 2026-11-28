import { Skeleton } from "~/components/ui/Skeleton";

/** Admin user profile (admin/user-profile.tsx, id admin-user-profile): back
 *  link, the p-5 identity header card with badges + actions, the KPI tiles
 *  (2/2/4-5), the pill tab nav, then the facts/tabs content card (p-5, facts
 *  dl sm:grid-cols-2, 620px tables). */
export function AdminUserProfileSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <Skeleton className="h-4 w-28" aria-hidden="true" />
      <header
        aria-hidden="true"
        className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-5 shadow-1 md:flex-row md:items-center md:justify-between"
      >
        <span className="flex items-center gap-3">
          <Skeleton className="size-12 shrink-0 rounded-full" />
          <span className="flex flex-col gap-1.5">
            <Skeleton className="h-6 w-44" />
            <Skeleton className="h-3.5 w-32" />
          </span>
        </span>
        <span className="flex flex-wrap gap-2">
          <Skeleton className="h-[38px] w-32 rounded-md" />
          <Skeleton className="h-[38px] w-28 rounded-md" />
        </span>
      </header>
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-hidden="true">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="rounded-lg border border-border bg-surface p-4 shadow-1">
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="mt-1.5 h-6 w-14" />
          </div>
        ))}
      </dl>
      <nav className="flex gap-1 overflow-x-auto rounded-lg border border-border bg-surface p-1.5 shadow-1" aria-hidden="true">
        {["w-28", "w-24", "w-32", "w-24"].map((w, i) => (
          <Skeleton key={i} className={`h-9 ${w} rounded-md`} />
        ))}
      </nav>
      <section aria-hidden="true" className="rounded-lg border border-border bg-surface p-5 shadow-1">
        <Skeleton className="h-5 w-40" />
        <dl className="mt-3 grid gap-x-6 gap-y-3 sm:grid-cols-2">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="flex justify-between gap-3">
              <Skeleton className="h-3.5 w-28" />
              <Skeleton className="h-3.5 w-40 max-w-full" />
            </div>
          ))}
        </dl>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[620px] text-sm">
            <thead className="border-b border-border bg-surface-tint/50">
              <tr>
                {["w-24", "w-32", "w-20", "w-20"].map((w, i) => (
                  <th key={i} className="px-3 py-2 text-start"><Skeleton className={`h-3 ${w}`} /></th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {Array.from({ length: 5 }, (_, r) => (
                <tr key={r}>
                  {["w-28", "w-36", "w-16", "w-16"].map((w, j) => (
                    <td key={j} className="px-3 py-2.5"><Skeleton className={`h-3.5 ${w}`} /></td>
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
