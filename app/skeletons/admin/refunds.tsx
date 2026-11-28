import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader, SkeletonTabs } from "~/skeletons/parts";

/** Admin refunds (admin/refunds.tsx): PageHeader + count, the status tab
 *  strip, then the request cards (p-4: items with size-16 evidence, the
 *  sm:grid-cols-3 decide form, the exchange fieldset). */
export function AdminRefundsSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <SkeletonPanelHeader />
      <SkeletonTabs widths={["w-28", "w-24", "w-24", "w-28", "w-20"]} />
      <ul className="mt-3 flex flex-col gap-3" aria-hidden="true">
        {Array.from({ length: 4 }, (_, i) => (
          <li key={i} className="rounded-md border border-border bg-surface p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Skeleton className="h-4 w-44" />
              <Skeleton className="h-6 w-20 rounded-md" />
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {Array.from({ length: 2 }, (_, j) => (
                <Skeleton key={j} className="size-16 rounded-md border border-border" />
              ))}
              <span className="flex flex-1 flex-col gap-1.5">
                <Skeleton className="h-3.5 w-48 max-w-full" />
                <Skeleton className="h-3.5 w-20" />
              </span>
            </div>
            <details className="mt-2" open={i === 0}>
              <summary className="cursor-pointer"><Skeleton className="h-4 w-28" /></summary>
              <div className="mt-2 grid gap-2 sm:grid-cols-3">
                {Array.from({ length: 3 }, (_, j) => (
                  <Skeleton key={j} className="h-[38px] rounded-md" />
                ))}
              </div>
              <div className="mt-2 rounded-md border border-action/40 bg-surface-tint p-3">
                <Skeleton className="h-3.5 w-3/4 max-w-full" />
              </div>
            </details>
          </li>
        ))}
      </ul>
    </div>
  );
}
