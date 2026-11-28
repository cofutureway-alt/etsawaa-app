import { Skeleton } from "~/components/ui/Skeleton";

/** Vendor product wizard (vendor/product-wizard.tsx, ids vendor-product-new
 *  and vendor-product-edit): header row, Stepper, autosave line, the step
 *  Card (p-5, sm:grid-cols-2 fields), footer buttons. */
export function VendorProductWizardSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <div className="flex flex-wrap items-center justify-between gap-3" aria-hidden="true">
        <Skeleton className="h-7 w-56" />
        <Skeleton className="h-3.5 w-24" />
      </div>
      <div className="flex items-center gap-2" aria-hidden="true">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className={`size-7 rounded-full border-2 border-surface ${i ? "flex-1 rounded-sm" : ""}`} />
        ))}
      </div>
      <div className="rounded-lg border border-border bg-surface shadow-1" aria-hidden="true">
        <div className="flex flex-col gap-4 p-5">
          <span className="flex flex-col gap-1.5">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-[46px] w-full" />
          </span>
          <div className="grid gap-4 sm:grid-cols-2">
            {Array.from({ length: 4 }, (_, i) => (
              <span key={i} className="flex flex-col gap-1.5">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-[46px] w-full" />
              </span>
            ))}
          </div>
          <Skeleton className="h-16 w-full rounded-md" />
        </div>
      </div>
      <div className="flex items-center justify-between gap-3" aria-hidden="true">
        <Skeleton className="h-[38px] w-28 rounded-md" />
        <Skeleton className="h-[50px] w-36 rounded-md" />
      </div>
    </div>
  );
}
