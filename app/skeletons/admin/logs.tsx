import { Skeleton } from "~/components/ui/Skeleton";

/** Admin audit log (admin/logs.tsx): one Card — the filter strip (small
 *  inputs + button) above a stack of collapsible rows (px-2.5 py-2). */
export function AdminLogsSkeleton() {
  return (
    <div aria-busy="true" className="rounded-lg border border-border bg-surface shadow-1">
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3" aria-hidden="true">
        <Skeleton className="h-4 w-32" />
      </div>
      <div className="p-4">
        <div className="flex flex-wrap items-end gap-2" aria-hidden="true">
          <Skeleton className="h-[38px] w-44 rounded-md" />
          <Skeleton className="h-[38px] w-36 rounded-md" />
          <Skeleton className="h-[38px] w-40 rounded-md" />
          <Skeleton className="h-[30px] w-20" />
        </div>
        <div className="mt-3 flex flex-col gap-1.5">
          {Array.from({ length: 10 }, (_, i) => (
            <div key={i} className="rounded-md border border-border/60 bg-surface px-2.5 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <Skeleton className="h-3.5 w-20" />
                <Skeleton className="h-3.5 w-16" />
                <Skeleton className="h-3.5 w-56 max-w-full" />
                <Skeleton className="ms-auto h-3.5 w-32" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
