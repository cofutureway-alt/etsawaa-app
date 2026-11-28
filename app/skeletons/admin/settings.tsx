import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader } from "~/skeletons/parts";

/** Admin settings (admin/settings.tsx): PageHeader, then the page-sized form:
 *  site identity Card (sm:grid-cols-2, 6 fields) and the design-tokens Card
 *  (token rows with size-11 swatches), closed by the save bar (px-4 py-3). */
export function AdminSettingsSkeleton() {
  return (
    <form className="flex flex-col gap-4" aria-busy="true">
      <SkeletonPanelHeader count={false} />
      <div aria-hidden="true" className="rounded-lg border border-border bg-surface shadow-1">
        <div className="border-b border-border px-4 py-3"><Skeleton className="h-4 w-40" /></div>
        <div className="grid gap-4 p-4 sm:grid-cols-2">
          {Array.from({ length: 6 }, (_, i) => (
            <span key={i} className="flex flex-col gap-1.5">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-[46px] w-full" />
            </span>
          ))}
        </div>
      </div>
      <div aria-hidden="true" className="rounded-lg border border-border bg-surface shadow-1">
        <div className="border-b border-border px-4 py-3"><Skeleton className="h-4 w-44" /></div>
        <div className="grid gap-4 p-4 sm:grid-cols-2">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="flex items-start gap-3 rounded-lg border border-border bg-surface-tint p-3">
              <Skeleton className="mt-1 size-11 shrink-0 rounded-md" />
              <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-[46px] w-full" />
              </span>
            </div>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface px-4 py-3 shadow-1" aria-hidden="true">
        <Skeleton className="h-3.5 w-40" />
        <Skeleton className="h-[38px] w-32 rounded-md" />
      </div>
    </form>
  );
}
