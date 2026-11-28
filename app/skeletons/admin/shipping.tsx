import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader } from "~/skeletons/parts";

/** Admin vendor-shipping approvals (admin/shipping.tsx): PageHeader + count,
 *  then the queue rows (rounded-lg p-4 sm:p-5) with the inline approve form
 *  (share input w-28) and the reject button. */
export function AdminShippingSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <SkeletonPanelHeader count={false} />
      <section className="flex flex-col gap-3" aria-hidden="true">
        <Skeleton className="h-5 w-44" />
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="rounded-lg border border-border bg-surface p-4 shadow-1 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-3">
                <Skeleton className="size-11 shrink-0 rounded-lg" />
                <span className="flex flex-col gap-1.5"><Skeleton className="h-4 w-44" /><Skeleton className="h-3.5 w-64 max-w-full" /></span>
              </span>
              <Skeleton className="h-6 w-24 rounded-md" />
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Skeleton className="h-3.5 w-28" />
              <Skeleton className="h-[38px] w-28 rounded-md" />
              <Skeleton className="h-[38px] w-32 rounded-md" />
              <Skeleton className="h-[38px] w-28 rounded-md" />
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}
