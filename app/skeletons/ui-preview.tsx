import { Skeleton } from "~/components/ui/Skeleton";

/**
 * ui-preview.tsx — STANDALONE (no layout): the page renders its own
 * max-w-page px-4 py-6 container, a header row with the language switch, then
 * stacked Card sections.
 */
export function UiPreviewSkeleton() {
  return (
    <div className="mx-auto w-full max-w-page px-4 py-6" aria-busy="true">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3" aria-hidden="true">
        <span className="flex flex-col gap-1.5">
          <Skeleton className="h-7 w-40" />
          <Skeleton className="h-4 w-56 max-w-full" />
        </span>
        <Skeleton className="h-9 w-24 rounded-md" />
      </header>
      <div className="flex flex-col gap-6">
        {Array.from({ length: 3 }, (_, s) => (
          <section key={s} aria-hidden="true" className="rounded-lg border border-border bg-surface shadow-1">
            <div className="border-b border-border p-4">
              <Skeleton className="h-5 w-40" />
            </div>
            <div className="p-4">
              <div className="grid gap-4 sm:grid-cols-2">
                {Array.from({ length: 4 }, (_, i) => (
                  <span key={i} className="flex flex-col gap-1.5">
                    <Skeleton className="h-4 w-24" />
                    <Skeleton className="h-[46px] w-full" />
                  </span>
                ))}
              </div>
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
