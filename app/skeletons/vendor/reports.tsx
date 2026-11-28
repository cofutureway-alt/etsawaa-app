import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader } from "~/skeletons/parts";

/** Vendor reports (vendor/reports.tsx): PageHeader (ledger count + date
 *  range form), then 4 KPI cards (sm:2 lg:4, border-t-4) and the breakdown
 *  card with px-4 sm:px-6 py-3.5 rows. */
export function VendorReportsSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true">
      <SkeletonPanelHeader
        actions={
          <span className="flex items-center gap-2">
            <Skeleton className="h-[30px] w-36 rounded-md" />
            <Skeleton className="h-[30px] w-36 rounded-md" />
            <Skeleton className="h-[30px] w-20 rounded-md" />
          </span>
        }
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-hidden="true">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className={`rounded-lg border border-t-4 bg-surface shadow-1 ${i % 2 ? "border-t-action" : "border-t-border"}`}>
            <div className="p-4 sm:p-5">
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="mt-1.5 h-6 w-20" />
              <Skeleton className="mt-1 h-3 w-28 max-w-full" />
            </div>
          </div>
        ))}
      </div>
      <div className="overflow-hidden rounded-lg border border-border bg-surface shadow-1" aria-hidden="true">
        <div className="px-4 py-4 sm:px-6"><Skeleton className="h-5 w-44" /></div>
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="flex items-center justify-between border-t border-border px-4 py-3.5 sm:px-6">
            <Skeleton className="h-4 w-48 max-w-full" />
            <Skeleton className="h-4 w-20" />
          </div>
        ))}
        <div className="flex items-center justify-between border-t border-border px-4 py-4 sm:px-6">
          <Skeleton className="h-5 w-20" />
          <Skeleton className="h-5 w-24" />
        </div>
      </div>
    </div>
  );
}
