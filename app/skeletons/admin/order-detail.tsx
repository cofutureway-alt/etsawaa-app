import { Skeleton } from "~/components/ui/Skeleton";

/** Admin order detail (admin/order-detail.tsx): the 8+4 layout — vendor group
 *  cards, returns panel and timeline on the left (lg:col-span-8), financial
 *  summary, delivery info and the print center on the right (lg:col-span-4). */
export function AdminOrderDetailSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true">
      <div
        aria-hidden="true"
        className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 shadow-1 sm:p-6"
      >
        <span className="flex flex-wrap items-center gap-3">
          <Skeleton className="h-7 w-44" />
          <Skeleton className="h-6 w-24 rounded-md" />
        </span>
        <Skeleton className="h-4 w-72 max-w-full" />
        <div className="flex flex-wrap gap-2">
          <Skeleton className="h-[38px] w-36 rounded-md" />
          <Skeleton className="h-[38px] w-44 rounded-md" />
        </div>
      </div>
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-8">
          {[1, 2].map((g) => (
            <section key={g} aria-hidden="true" className="rounded-lg border border-border bg-surface shadow-1">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
                <Skeleton className="h-5 w-44" />
                <Skeleton className="h-6 w-24 rounded-md" />
              </div>
              <ul className="divide-y divide-border">
                {Array.from({ length: 2 }, (_, i) => (
                  <li key={i} className="flex items-center gap-3 px-4 py-2.5">
                    <Skeleton className="size-12 shrink-0 rounded-md border border-border" />
                    <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                      <Skeleton className="h-4 w-3/4" />
                      <Skeleton className="h-3.5 w-24" />
                    </span>
                    <Skeleton className="h-4 w-16" />
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <section aria-hidden="true" className="rounded-lg border border-border bg-surface shadow-1">
            <div className="border-b border-border px-4 py-3"><Skeleton className="h-5 w-40" /></div>
            <ol className="flex flex-col gap-3 p-4">
              {Array.from({ length: 4 }, (_, i) => (
                <li key={i} className="flex gap-3">
                  <Skeleton className="mt-1 size-4 shrink-0 rounded-full border-2 border-surface" />
                  <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <Skeleton className="h-4 w-48 max-w-full" />
                    <Skeleton className="h-3.5 w-32" />
                  </span>
                </li>
              ))}
            </ol>
          </section>
        </div>
        <aside className="space-y-6 lg:col-span-4" aria-hidden="true">
          {Array.from({ length: 3 }, (_, c) => (
            <div key={c} className="rounded-lg border border-border bg-surface shadow-1">
              <div className="border-b border-border px-4 py-3"><Skeleton className="h-4 w-32" /></div>
              <div className="flex flex-col gap-2 p-4">
                {Array.from({ length: c === 0 ? 5 : 3 }, (_, i) => (
                  <div key={i} className="flex justify-between gap-3">
                    <Skeleton className="h-3.5 w-24" />
                    <Skeleton className="h-3.5 w-24" />
                  </div>
                ))}
                {c === 2 ? (
                  <div className="mt-2 grid grid-cols-2 gap-2 border-t border-border pt-3">
                    {Array.from({ length: 4 }, (_, i) => (
                      <Skeleton key={i} className="h-9 rounded-md" />
                    ))}
                  </div>
                ) : null}
              </div>
            </div>
          ))}
        </aside>
      </div>
    </div>
  );
}
