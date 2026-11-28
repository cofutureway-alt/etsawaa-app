import { Skeleton } from "~/components/ui/Skeleton";

/** static-page.tsx — breadcrumbs + the max-w-[900px] document card with the
 *  prose column (max-w-[68ch]) and the CTA row. */
export function StaticPageSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <Skeleton className="h-4 w-40" aria-hidden="true" />
      <article
        aria-hidden="true"
        className="mx-auto w-full max-w-[900px] rounded-lg border border-border bg-surface p-5 sm:p-8"
      >
        <Skeleton className="mb-4 h-7 w-56" />
        <div className="max-w-[68ch]">
          <div className="flex flex-col gap-4">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-5/6" />
            <Skeleton className="mt-3 h-5 w-40 border-t border-border pt-4" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="mt-3 h-4 w-full" />
            <Skeleton className="h-4 w-3/4" />
          </div>
          <div className="mt-6 flex flex-col gap-2 border-t border-border pt-5">
            <Skeleton className="h-11 w-40 rounded-md" />
          </div>
        </div>
      </article>
    </div>
  );
}
