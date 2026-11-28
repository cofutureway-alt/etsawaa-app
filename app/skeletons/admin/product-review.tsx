import { Skeleton } from "~/components/ui/Skeleton";

/** Admin product review (admin/product-review.tsx, id admin-product-review):
 *  back link, the summary card (size-28/32 image + title, then the bordered
 *  6-stat dl strip), then the lg:[1fr_340px] grid — gallery/variants/specs
 *  cards on the left, the decision aside (border-2) and history on the right. */
export function AdminProductReviewSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <Skeleton className="h-4 w-28" aria-hidden="true" />
      <div aria-hidden="true" className="overflow-hidden rounded-lg border border-border bg-surface shadow-1">
        <div className="flex flex-col gap-4 p-4 sm:flex-row sm:p-5">
          <Skeleton className="size-28 shrink-0 rounded-lg border border-border sm:size-32" />
          <span className="flex min-w-0 flex-1 flex-col gap-2">
            <Skeleton className="h-7 w-full max-w-md" />
            <Skeleton className="h-4 w-64 max-w-full" />
            <Skeleton className="h-4 w-2/3 max-w-md" />
          </span>
        </div>
        <dl className="grid grid-cols-2 border-t border-border sm:grid-cols-3 lg:grid-cols-6">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="flex flex-col gap-0.5 border-b border-e border-border px-4 py-3 lg:border-b-0 lg:last:border-e-0">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-4 w-12" />
            </div>
          ))}
        </dl>
        <Skeleton className="h-10 w-full rounded-none border-t border-border" />
      </div>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-5" aria-hidden="true">
          <div className="rounded-lg border border-border bg-surface p-4 shadow-1">
            <Skeleton className="mb-3 h-5 w-24" />
            <Skeleton className="mx-auto aspect-square max-h-[420px] w-full max-w-md rounded-md" />
            <div className="mt-3 flex gap-2">
              {Array.from({ length: 5 }, (_, i) => (
                <Skeleton key={i} className="size-16 rounded-md border-2 border-border" />
              ))}
            </div>
          </div>
          <div className="rounded-lg border border-border bg-surface p-4 shadow-1">
            <Skeleton className="mb-3 h-5 w-32" />
            <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} className="flex justify-between gap-3">
                  <Skeleton className="h-3.5 w-28" />
                  <Skeleton className="h-3.5 w-32 max-w-full" />
                </div>
              ))}
            </dl>
          </div>
        </div>
        <aside aria-hidden="true" className="flex flex-col gap-4 lg:sticky lg:top-4">
          <div className="flex flex-col gap-3 rounded-lg border-2 border-action/40 bg-surface p-4 shadow-1">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-24 w-full rounded-md" />
            <Skeleton className="h-[38px] w-full rounded-md" />
            <Skeleton className="h-[50px] w-full rounded-md" />
          </div>
          <div className="rounded-lg border border-border bg-surface shadow-1">
            <div className="border-b border-border px-4 py-3"><Skeleton className="h-4 w-28" /></div>
            <ol className="divide-y divide-border">
              {Array.from({ length: 3 }, (_, i) => (
                <li key={i} className="px-4 py-2.5">
                  <div className="flex justify-between gap-3">
                    <Skeleton className="h-3.5 w-24" />
                    <Skeleton className="h-3.5 w-32" />
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </aside>
      </div>
    </div>
  );
}
