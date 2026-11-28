import { Skeleton } from "~/components/ui/Skeleton";

/** legal.tsx — the narrow max-w-3xl (py-8) document card (LegalDocument):
 *  h1, the tinted two-column contents box, then numbered sections; the print
 *  link under the card. */
export function LegalSkeleton() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8" aria-busy="true">
      <div aria-hidden="true" className="rounded-lg border border-border bg-surface p-5 shadow-1 sm:p-8">
        <div className="flex flex-col gap-5">
          <span className="flex h-8 items-center"><Skeleton className="h-6 w-56 max-w-full" /></span>
          <div className="rounded-lg border border-border bg-surface-tint/50 p-4">
            <span className="mb-2 flex h-4 items-center"><Skeleton className="h-3 w-20" /></span>
            <div className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
              {Array.from({ length: 18 }, (_, i) => (
                <span key={i} className="flex h-5 items-center">
                  <Skeleton className={`h-3.5 ${["w-28", "w-36", "w-32", "w-40", "w-24", "w-36"][i % 6]}`} />
                </span>
              ))}
            </div>
          </div>
          {Array.from({ length: 2 }, (_, k) => (
            <div key={k} className="flex flex-col">
              <span className="mb-2 flex h-6 items-center"><Skeleton className="h-4 w-40" /></span>
              <div className="flex flex-col gap-2">
                {Array.from({ length: 3 }, (_, j) => (
                  <span key={j} className="flex flex-col gap-1.5 py-0.5">
                    <Skeleton className="h-3.5 w-full" />
                    <Skeleton className="h-3.5 w-4/6" />
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
      <span className="mt-3 flex h-5 items-center justify-center" aria-hidden="true"><Skeleton className="h-4 w-24" /></span>
    </div>
  );
}
