import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader } from "~/skeletons/parts";

/** Admin events (admin/events.tsx): PageHeader with status badge + buttons,
 *  then stacked p-4 sm:p-6 cards: the active event, the discounts editor with
 *  chips, the auto-enrolled vendors list. */
export function AdminEventsSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true">
      <SkeletonPanelHeader
        count={false}
        actions={
          <>
            <Skeleton className="h-[30px] w-20 rounded-md" />
            <Skeleton className="h-[30px] w-28 rounded-md" />
          </>
        }
      />
      {[1, 2, 3].map((s) => (
        <section key={s} aria-hidden="true" className="rounded-lg border border-border bg-surface p-4 shadow-1 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Skeleton className="h-6 w-48" />
            <Skeleton className="h-[30px] w-28 rounded-md" />
          </div>
          {s === 1 ? (
            <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {Array.from({ length: 4 }, (_, i) => (
                <Skeleton key={i} className="h-9 rounded-md" />
              ))}
            </div>
          ) : (
            <>
              <Skeleton className="mt-3 h-[46px] w-full max-w-md rounded-md" />
              <div className="flex flex-wrap gap-2 pt-2">
                {Array.from({ length: 4 }, (_, i) => (
                  <Skeleton key={i} className="h-8 w-40 rounded-lg" />
                ))}
              </div>
              <div className="mt-4 divide-y divide-border/50 overflow-hidden rounded-lg border border-border">
                {Array.from({ length: 4 }, (_, i) => (
                  <div key={i} className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center">
                    <Skeleton className="h-5 w-52" />
                    <Skeleton className="h-9 w-36 rounded-md" />
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
      ))}
    </div>
  );
}
