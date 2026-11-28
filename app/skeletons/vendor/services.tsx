import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader } from "~/skeletons/parts";

/** Vendor services (vendor/services.tsx, id vendor-services): PageHeader, the
 *  gradient hero card (rounded-2xl p-5 sm:p-7 — flat block in the skeleton),
 *  tab nav, group chips, then service cards (sm:2 xl:3, 16/9 cover + p-5
 *  body) or the order list with 6-step progress bars. */
export function VendorServicesSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <SkeletonPanelHeader count={false} actions={<Skeleton className="h-[38px] w-36 rounded-md" />} />
      <div aria-hidden="true" className="overflow-hidden rounded-2xl p-5 shadow-1 sm:p-7">
        <Skeleton className="h-6 w-56" />
        <Skeleton className="mt-2 h-4 w-full max-w-xl" />
        <Skeleton className="mt-3 h-[38px] w-40 rounded-md" />
      </div>
      <div className="flex gap-1.5 rounded-lg border border-border bg-surface p-1.5 shadow-1" aria-hidden="true">
        {["w-28", "w-24"].map((w, i) => (
          <Skeleton key={i} className={`h-9 ${w} rounded-md`} />
        ))}
      </div>
      <div className="flex gap-2 overflow-hidden" aria-hidden="true">
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className="h-10 w-28 shrink-0 rounded-full" />
        ))}
      </div>
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => (
          <li key={i} className="overflow-hidden rounded-2xl border border-border bg-surface shadow-1">
            <Skeleton className="aspect-[16/9] w-full rounded-none" />
            <div className="p-5">
              <Skeleton className="h-5 w-3/4" />
              <Skeleton className="mt-2 h-4 w-full" />
              <Skeleton className="mt-1 h-4 w-2/3" />
              <Skeleton className="mt-3 h-[38px] w-32 rounded-md" />
            </div>
          </li>
        ))}
      </ul>
      <ul className="flex flex-col gap-3" aria-hidden="true">
        {Array.from({ length: 2 }, (_, i) => (
          <li key={i} className="rounded-xl border border-border bg-surface p-4 shadow-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Skeleton className="h-4 w-48" />
              <Skeleton className="h-6 w-24 rounded-md" />
            </div>
            <ol className="mt-2 grid grid-cols-6 gap-1">
              {Array.from({ length: 6 }, (_, j) => (
                <Skeleton key={j} className="h-1.5 w-full rounded-full" />
              ))}
            </ol>
          </li>
        ))}
      </ul>
    </div>
  );
}
