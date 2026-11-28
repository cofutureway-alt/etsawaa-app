import { Skeleton } from "~/components/ui/Skeleton";

/** Account return request (account/return-new.tsx): the max-w-2xl wizard —
 *  kind radio cards, per-item qty rows, 3 resolution cards, notes textarea. */
export function AccountReturnNewSkeleton() {
  return (
    <div className="max-w-2xl" aria-busy="true">
      <Skeleton className="h-4 w-24" aria-hidden="true" />
      <Skeleton className="mt-1 h-7 w-48" aria-hidden="true" />
      <form className="mt-4 flex flex-col gap-5" aria-hidden="true">
        <fieldset className="flex flex-col gap-2">
          <Skeleton className="h-4 w-28" />
          {Array.from({ length: 2 }, (_, i) => (
            <span key={i} className="flex items-start gap-3 rounded-md border border-border p-3">
              <Skeleton className="size-4 shrink-0" />
              <span className="flex flex-1 flex-col gap-1.5">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-3.5 w-48 max-w-full" />
              </span>
            </span>
          ))}
        </fieldset>
        <fieldset className="flex flex-col gap-2">
          <Skeleton className="h-4 w-20" />
          <div className="flex items-center justify-between rounded-md border border-border p-3">
            <span className="flex flex-1 flex-col gap-1.5">
              <Skeleton className="h-4 w-48 max-w-full" />
              <Skeleton className="h-3.5 w-20" />
            </span>
            <Skeleton className="h-9 w-20" />
          </div>
        </fieldset>
        <fieldset className="flex flex-col gap-2">
          <Skeleton className="h-4 w-24" />
          <div className="grid gap-2 sm:grid-cols-3">
            {Array.from({ length: 3 }, (_, i) => (
              <span key={i} className="rounded-md border border-border p-3">
                <Skeleton className="h-4 w-20" />
                <Skeleton className="mt-1.5 h-3.5 w-full" />
              </span>
            ))}
          </div>
        </fieldset>
        <span className="flex flex-col gap-1.5">
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-24 w-full" />
        </span>
        <Skeleton className="h-11 w-fit px-6 rounded-md" />
      </form>
    </div>
  );
}
