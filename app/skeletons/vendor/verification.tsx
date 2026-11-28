import { Skeleton } from "~/components/ui/Skeleton";

/** Vendor verification (vendor/verification.tsx): h1, the state hero
 *  (rounded-xl border-2 p-4), the document panels (rounded-xl p-4 with
 *  sm:grid-cols-2 doc rows), resubmit form, history list. */
export function VendorVerificationSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <Skeleton className="h-7 w-48" aria-hidden="true" />
      <div aria-hidden="true" className="flex items-start gap-3 rounded-xl border-2 border-border p-4">
        <Skeleton className="size-10 shrink-0 rounded-full" />
        <span className="flex min-w-0 flex-1 flex-col gap-1.5">
          <Skeleton className="h-5 w-48" />
          <Skeleton className="h-4 w-full max-w-md" />
        </span>
      </div>
      {Array.from({ length: 3 }, (_, s) => (
        <section key={s} aria-hidden="true" className="rounded-xl border border-border bg-surface p-4">
          <div className="flex items-center justify-between gap-2">
            <Skeleton className="h-5 w-44" />
            <Skeleton className="h-6 w-20 rounded-md" />
          </div>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2">
            {Array.from({ length: 2 }, (_, i) => (
              <li key={i} className="flex items-center gap-3 rounded-lg border border-border p-2.5">
                <Skeleton className="size-9 shrink-0 rounded-md" />
                <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <Skeleton className="h-4 w-32 max-w-full" />
                  <Skeleton className="h-3.5 w-24" />
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <section aria-hidden="true" className="flex flex-col items-start gap-2 rounded-xl border border-border bg-surface p-4">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-4 w-full max-w-md" />
        <Skeleton className="h-[38px] w-40 rounded-md" />
      </section>
      <section aria-hidden="true" className="rounded-xl border border-border bg-surface">
        <div className="border-b border-border p-4"><Skeleton className="h-5 w-32" /></div>
        <ol className="divide-y divide-border">
          {Array.from({ length: 3 }, (_, i) => (
            <li key={i} className="flex items-center justify-between gap-2 px-4 py-2.5">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-3.5 w-28" />
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
