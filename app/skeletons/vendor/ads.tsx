import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader } from "~/skeletons/parts";

/** Vendor ads (vendor/ads.tsx): PageHeader, the 5-tile stat strip (grid-cols-2
 *  lg:grid-cols-5, rounded-xl p-4), the tab nav, then package cards
 *  (sm:2 xl:3, rounded-2xl p-5), order cards with 3-step bars and campaign
 *  cards (md:grid-cols-2). */
export function VendorAdsSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <SkeletonPanelHeader count={false} actions={<Skeleton className="h-[38px] w-40 rounded-md" />} />
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-5" aria-hidden="true">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className={`flex flex-col gap-1 rounded-xl border p-4 shadow-1 ${i === 0 ? "border-action/30 bg-surface" : "border-border bg-surface"}`}>
            <Skeleton className="h-3.5 w-20" />
            <Skeleton className="mt-1 h-6 w-14" />
          </div>
        ))}
      </dl>
      <div className="flex gap-1.5 rounded-lg border border-border bg-surface p-1.5 shadow-1" aria-hidden="true">
        {["w-28", "w-32", "w-24"].map((w, i) => (
          <Skeleton key={i} className={`h-9 ${w} rounded-md`} />
        ))}
      </div>
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-hidden="true">
        {Array.from({ length: 3 }, (_, i) => (
          <li key={i} className="rounded-2xl border border-border bg-surface p-5 shadow-1">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="mt-2 h-4 w-3/4" />
            <Skeleton className="mt-3 h-9 w-28 rounded-md" />
          </li>
        ))}
      </ul>
      <ul className="flex flex-col gap-3" aria-hidden="true">
        {Array.from({ length: 2 }, (_, i) => (
          <li key={i} className="rounded-xl border border-border bg-surface p-4 shadow-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Skeleton className="h-4 w-44" />
              <Skeleton className="h-6 w-24 rounded-md" />
            </div>
            <ol className="mt-2 grid grid-cols-3 gap-1.5">
              {Array.from({ length: 3 }, (_, j) => (
                <Skeleton key={j} className="h-1.5 w-full rounded-full" />
              ))}
            </ol>
          </li>
        ))}
      </ul>
      <ul className="grid gap-3 md:grid-cols-2" aria-hidden="true">
        {Array.from({ length: 2 }, (_, i) => (
          <li key={i} className="rounded-xl border border-border bg-surface p-4 shadow-1">
            <Skeleton className="h-4 w-3/4" />
            <div className="mt-2 grid grid-cols-4 gap-2">
              {Array.from({ length: 4 }, (_, j) => (
                <span key={j} className="flex flex-col gap-1"><Skeleton className="h-3 w-14" /><Skeleton className="h-3.5 w-10" /></span>
              ))}
            </div>
            <Skeleton className="mt-3 h-1.5 w-full rounded-full" />
          </li>
        ))}
      </ul>
    </div>
  );
}
