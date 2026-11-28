import { Skeleton } from "~/components/ui/Skeleton";

/** legal-accept.tsx — max-w-3xl (py-8): title block, the scrollable document
 *  card with the accept row, the signature field and the submit button. */
export function LegalAcceptSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-8" aria-busy="true">
      <span className="flex flex-col gap-1.5" aria-hidden="true">
        <Skeleton className="h-8 w-64 max-w-full" />
        <Skeleton className="h-4 w-full max-w-xl" />
      </span>
      <section aria-hidden="true" className="overflow-hidden rounded-lg border border-border bg-surface shadow-1">
        <div className="flex max-h-[50vh] flex-col gap-3 overflow-hidden p-5">
          <Skeleton className="h-5 w-56" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-5/6" />
          <Skeleton className="h-4 w-4/6" />
          <Skeleton className="h-4 w-3/4" />
        </div>
        <div className="flex items-start gap-2 border-t border-border p-4">
          <Skeleton className="mt-0.5 size-4" />
          <Skeleton className="h-4 w-64 max-w-full" />
        </div>
      </section>
      <section aria-hidden="true" className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 shadow-1">
        <Skeleton className="h-5 w-40" />
        <span className="flex flex-col gap-1.5">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-[46px] w-full" />
        </span>
        <Skeleton className="h-[38px] w-40" />
      </section>
    </div>
  );
}
