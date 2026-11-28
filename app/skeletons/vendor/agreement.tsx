import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader } from "~/skeletons/parts";

/** Vendor agreement (vendor/agreement.tsx): PageHeader + print button, then
 *  the lg:grid-cols-12 layout — the contract card (lg:col-span-8, p-5 sm:p-8:
 *  logo line, second-party facts grid, document lines, signature blocks)
 *  beside the signed-status + records aside (lg:col-span-4). */
export function VendorAgreementSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <SkeletonPanelHeader actions={<Skeleton className="h-[38px] w-32 rounded-md" />} />
      <div className="grid items-start gap-4 lg:grid-cols-12">
        <div
          aria-hidden="true"
          className="flex flex-col gap-6 rounded-lg border border-border bg-surface p-5 shadow-1 sm:p-8 lg:col-span-8"
        >
          <Skeleton className="h-14 w-44" />
          <div className="rounded-md border border-border p-4">
            <Skeleton className="h-4 w-32" />
            <div className="mt-3 grid gap-y-2 sm:grid-cols-2">
              {Array.from({ length: 4 }, (_, i) => (
                <div key={i} className="flex justify-between gap-3">
                  <Skeleton className="h-3.5 w-24" />
                  <Skeleton className="h-3.5 w-32" />
                </div>
              ))}
            </div>
          </div>
          <div className="flex flex-col gap-2.5">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-5/6" />
            <Skeleton className="h-4 w-4/6" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-3/4" />
          </div>
          <div className="grid gap-6 border-t border-border pt-5 sm:grid-cols-2">
            {Array.from({ length: 2 }, (_, i) => (
              <div key={i} className="flex flex-col gap-2">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-10 w-40 rounded-md" />
              </div>
            ))}
          </div>
        </div>
        <aside className="flex flex-col gap-4 lg:col-span-4" aria-hidden="true">
          <div className="rounded-lg border border-border bg-surface shadow-1">
            <div className="border-b border-border p-4"><Skeleton className="h-5 w-36" /></div>
            <div className="flex flex-col gap-2.5 p-4">
              {Array.from({ length: 3 }, (_, i) => (
                <div key={i} className="flex justify-between gap-3">
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-4 w-28" />
                </div>
              ))}
            </div>
          </div>
          <div className="rounded-lg border border-border bg-surface shadow-1">
            <div className="border-b border-border p-4"><Skeleton className="h-5 w-32" /></div>
            <ul className="flex flex-col gap-2 p-4 text-xs">
              {Array.from({ length: 4 }, (_, i) => (
                <li key={i} className="flex justify-between gap-3">
                  <Skeleton className="h-3.5 w-40 max-w-full" />
                  <Skeleton className="h-3.5 w-20" />
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </div>
    </div>
  );
}
