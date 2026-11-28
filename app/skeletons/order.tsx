import { Skeleton } from "~/components/ui/Skeleton";

/**
 * order.tsx — the page adds its own max-w-page px-4 py-6 wrapper inside the
 * layout <main>; skeleton repeats it. Status banner, track row, vendor-group
 * cards (size-12 item images), totals card.
 */
export function OrderSkeleton() {
  return (
    <div className="mx-auto w-full max-w-page px-4 py-6" aria-busy="true">
      <span className="flex flex-col gap-1.5" aria-hidden="true">
        <Skeleton className="h-7 w-56" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </span>
      <Skeleton className="mt-4 h-[72px] w-full rounded-md" aria-hidden="true" />
      <div className="mt-4 flex flex-wrap gap-2" aria-hidden="true">
        <Skeleton className="h-[38px] w-32 rounded-md" />
        <Skeleton className="h-[38px] w-56" />
        <Skeleton className="h-[38px] w-24 rounded-md" />
      </div>
      <div className="mt-6 flex flex-col gap-4">
        {Array.from({ length: 2 }, (_, g) => (
          <section key={g} aria-hidden="true" className="rounded-md border border-border bg-surface p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Skeleton className="h-5 w-44" />
              <Skeleton className="h-6 w-24 rounded-md" />
            </div>
            <ul className="mt-1 flex flex-col divide-y divide-border">
              {Array.from({ length: 2 }, (_, i) => (
                <li key={i} className="flex items-center gap-3 py-2.5">
                  <Skeleton className="size-12 shrink-0 rounded-md border border-border" />
                  <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <Skeleton className="h-4 w-3/4" />
                    <Skeleton className="h-3.5 w-24" />
                  </span>
                  <Skeleton className="h-6 w-20 rounded-md" />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <section aria-hidden="true" className="mt-4 rounded-md border border-border bg-surface p-4">
        <div className="flex flex-col gap-1.5">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex justify-between">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-4 w-16" />
            </div>
          ))}
          <div className="mt-1 flex justify-between border-t border-border pt-2">
            <Skeleton className="h-5 w-20" />
            <Skeleton className="h-5 w-24" />
          </div>
        </div>
      </section>
    </div>
  );
}
