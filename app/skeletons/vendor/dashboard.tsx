import { Skeleton } from "~/components/ui/Skeleton";

/** Vendor dashboard (vendor/dashboard.tsx): store banner card (p-5,
 *  size-12 tile + button), achievements card, status KPI tiles
 *  (sm:2 lg:4, border-t-[3px]), then the analytics section (period pills, 6
 *  KPI tiles at xl, the 180px revenue chart, 2fr/1fr chart row) and insights
 *  (lg:grid-cols-2). */
export function VendorDashboardSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <div aria-hidden="true" className="rounded-lg border border-border border-t-[3px] border-t-action bg-surface shadow-1">
        <div className="flex flex-wrap items-center justify-between gap-4 p-5">
          <span className="flex items-center gap-3">
            <Skeleton className="size-12 shrink-0 rounded-lg" />
            <span className="flex flex-col gap-1.5">
              <Skeleton className="h-5 w-44" />
              <Skeleton className="h-3.5 w-32" />
            </span>
          </span>
          <Skeleton className="h-[38px] w-40 rounded-md" />
        </div>
      </div>
      <div className="rounded-lg border border-border bg-surface shadow-1" aria-hidden="true">
        <div className="flex flex-col gap-4 p-5">
          <Skeleton className="h-5 w-48" />
          {Array.from({ length: 2 }, (_, i) => (
            <span key={i} className="flex flex-col gap-1.5">
              <span className="flex justify-between"><Skeleton className="h-4 w-32" /><Skeleton className="h-4 w-12" /></span>
              <Skeleton className="h-2 w-full rounded-full" />
            </span>
          ))}
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-hidden="true">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="rounded-lg border border-border border-t-[3px] border-t-action bg-surface p-4 shadow-1">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="mt-1.5 h-7 w-16" />
            <Skeleton className="mt-1 h-3.5 w-28 max-w-full" />
          </div>
        ))}
      </div>
      <section className="flex flex-col gap-4" aria-hidden="true">
        <div className="flex gap-1 rounded-lg border border-border bg-surface p-1 shadow-1">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className={`h-8 ${["w-24", "w-28", "w-20"][i]} rounded-md`} />
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="rounded-xl border border-border bg-surface p-4 shadow-1">
              <Skeleton className="h-3.5 w-20" />
              <Skeleton className="mt-1.5 h-6 w-14" />
            </div>
          ))}
        </div>
        <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <div className="rounded-lg border border-border bg-surface p-4 shadow-1">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="mt-3 h-[180px] w-full rounded-md" />
          </div>
          <div className="rounded-lg border border-border bg-surface p-4 shadow-1">
            <Skeleton className="h-5 w-32" />
            <div className="mt-3 flex flex-col gap-2.5">
              {Array.from({ length: 4 }, (_, i) => (
                <span key={i} className="flex flex-col gap-1">
                  <span className="flex justify-between"><Skeleton className="h-3.5 w-24" /><Skeleton className="h-3.5 w-10" /></span>
                  <Skeleton className="h-2 w-full rounded-full" />
                </span>
              ))}
            </div>
          </div>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          {Array.from({ length: 2 }, (_, i) => (
            <div key={i} className="rounded-lg border border-border bg-surface p-4 shadow-1">
              <Skeleton className="h-5 w-44" />
              <div className="mt-3 flex flex-col gap-2">
                {Array.from({ length: 3 }, (_, j) => (
                  <div key={j} className="flex items-center gap-3">
                    <Skeleton className="size-10 shrink-0 rounded-md" />
                    <span className="flex flex-1 flex-col gap-1.5">
                      <Skeleton className="h-4 w-3/4" />
                      <Skeleton className="h-3.5 w-1/3" />
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-20 rounded-lg border border-border" />
          ))}
        </div>
      </section>
    </div>
  );
}
