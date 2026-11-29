import { Skeleton } from "~/components/ui/Skeleton";

export function AdminErrorLogsSkeleton() {
  return <div aria-busy="true" className="min-w-0 space-y-5">
    <div className="space-y-2" aria-hidden="true"><Skeleton className="h-6 w-40" /><Skeleton className="h-4 w-72 max-w-full" /></div>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-hidden="true">
      {Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-16 w-full" />)}
    </div>
    <div className="divide-y divide-border rounded-lg border border-border bg-surface" aria-hidden="true">
      {Array.from({ length: 5 }, (_, i) => <div key={i} className="space-y-3 p-4">
        <Skeleton className="h-4 w-40" /><Skeleton className="h-4 w-full max-w-lg" /><Skeleton className="h-4 w-56 max-w-full" />
      </div>)}
    </div>
  </div>;
}
