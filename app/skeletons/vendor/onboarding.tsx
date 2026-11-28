import { Skeleton } from "~/components/ui/Skeleton";

/**
 * vendor/onboarding.tsx — STANDALONE full-screen wizard (WizardShell):
 * min-h-dvh bg-surface-alt py-6 with its own max-w-[860px] px-4 column —
 * title block, Stepper, autosave line, the step Card (p-5 fields), footer.
 */
export function VendorOnboardingSkeleton() {
  return (
    <div className="min-h-dvh bg-surface-alt py-6" aria-busy="true">
      <div className="mx-auto w-full max-w-[860px] px-4">
        <div className="flex flex-col gap-5" aria-hidden="true">
          <span className="flex flex-col gap-2">
            <Skeleton className="h-7 w-64 max-w-full" />
            <Skeleton className="h-4 w-full max-w-lg" />
          </span>
          <div className="flex items-center gap-2">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className={`size-7 rounded-full border-2 border-surface ${i ? "flex-1 rounded-sm" : ""}`} />
            ))}
          </div>
          <div className="flex items-center justify-between text-xs">
            <Skeleton className="h-3.5 w-40" />
            <Skeleton className="h-3.5 w-24" />
          </div>
          <div className="rounded-lg border border-border bg-surface shadow-1">
            <div className="flex flex-col gap-4 p-5">
              <div className="grid gap-4 sm:grid-cols-2">
                {Array.from({ length: 4 }, (_, i) => (
                  <span key={i} className="flex flex-col gap-1.5">
                    <Skeleton className="h-4 w-28" />
                    <Skeleton className="h-[46px] w-full" />
                  </span>
                ))}
              </div>
            </div>
          </div>
          <div className="flex items-center justify-between gap-3">
            <Skeleton className="h-[38px] w-28 rounded-md" />
            <Skeleton className="h-[50px] w-36 rounded-md" />
          </div>
        </div>
      </div>
    </div>
  );
}
