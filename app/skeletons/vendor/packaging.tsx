import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader } from "~/skeletons/parts";

/** Vendor packaging store (vendor/packaging.tsx, id vendor-packaging):
 *  PageHeader + orders link, then the lg:grid-cols-12 layout — item cards
 *  (lg:col-span-8, sm:grid-cols-2, size-20 thumbs + qty input) beside the
 *  sticky cart aside (lg:col-span-4: plan options, methods, totals, submit). */
export function VendorPackagingSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <SkeletonPanelHeader actions={<Skeleton className="h-[38px] w-36 rounded-md" />} />
      <div className="grid items-start gap-4 lg:grid-cols-12">
        <section className="flex flex-col gap-3 lg:col-span-8" aria-hidden="true">
          {Array.from({ length: 3 }, (_, g) => (
            <div key={g} className="flex flex-col gap-2">
              <Skeleton className="h-5 w-40" />
              <ul className="grid gap-3 sm:grid-cols-2">
                {Array.from({ length: 2 }, (_, i) => (
                  <li key={i} className="flex gap-3 rounded-lg border border-border bg-surface p-3 shadow-1">
                    <Skeleton className="size-20 shrink-0 rounded-md border border-border" />
                    <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                      <Skeleton className="h-4 w-3/4" />
                      <Skeleton className="h-3.5 w-20" />
                      <Skeleton className="mt-auto h-9 w-20 rounded-md" />
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
        <aside
          aria-hidden="true"
          className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 shadow-1 lg:sticky lg:top-4 lg:col-span-4"
        >
          <Skeleton className="h-5 w-32" />
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-14 w-full rounded-md" />
          ))}
          <div className="flex gap-2">
            <Skeleton className="h-10 flex-1 rounded-md" />
            <Skeleton className="h-10 flex-1 rounded-md" />
          </div>
          <dl className="grid grid-cols-2 gap-y-1 border-t border-border pt-2">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="flex justify-between gap-3">
                <Skeleton className="h-3.5 w-16" />
                <Skeleton className="h-3.5 w-14" />
              </div>
            ))}
          </dl>
          <Skeleton className="h-[50px] w-full rounded-md" />
        </aside>
      </div>
    </div>
  );
}
