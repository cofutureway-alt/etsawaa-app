import { Skeleton } from "~/components/ui/Skeleton";

/**
 * The phone confirmation choice before a code is requested.
 */
export function PhoneSkeleton() {
  return (
    <div aria-busy="true" className="w-full max-w-md rounded-lg border border-border bg-surface shadow-1">
      <div className="flex flex-col gap-5 p-6" aria-hidden="true">
        <span className="flex flex-col gap-1.5">
          <Skeleton className="h-7 w-40" />
          <Skeleton className="h-4 w-64 max-w-full" />
        </span>
        <div className="flex justify-center rounded-lg bg-surface-tint p-3">
          <Skeleton className="h-5 w-32" />
        </div>
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-10 w-full" />
      </div>
    </div>
  );
}
