import { Skeleton } from "~/components/ui/Skeleton";

export function AdminBackupsSkeleton() {
  return <div aria-busy="true" className="min-w-0 space-y-5">
    <div className="space-y-2" aria-hidden="true"><Skeleton className="h-6 w-40" /><Skeleton className="h-4 w-72 max-w-full" /></div>
    <div className="space-y-4 rounded-lg border border-border bg-surface p-4 sm:p-6" aria-hidden="true">
      <div className="flex flex-wrap items-center justify-between gap-4"><Skeleton className="h-6 w-56" /><Skeleton className="h-11 w-52" /></div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
    </div>
    <div className="divide-y divide-border rounded-lg border border-border bg-surface" aria-hidden="true">
      {Array.from({ length: 4 }, (_, i) => <div key={i} className="flex flex-wrap items-center gap-4 p-4">
        <Skeleton className="h-4 w-40" /><Skeleton className="h-4 w-32" /><Skeleton className="h-4 w-16" /><Skeleton className="h-11 w-28" />
      </div>)}
    </div>
  </div>;
}
