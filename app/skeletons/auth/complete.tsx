import { Skeleton } from "~/components/ui/Skeleton";

/**
 * auth/complete.tsx — the Card (max-w-md, p-6, gap-5): avatar row (size-14) +
 * name, then fullName + two phone fields, lg block submit.
 */
export function CompleteSkeleton() {
  return (
    <div aria-busy="true" className="w-full max-w-md rounded-lg border border-border bg-surface shadow-1">
      <div className="flex flex-col gap-5 p-6" aria-hidden="true">
        <div className="flex items-center gap-3">
          <Skeleton className="size-14 shrink-0 rounded-full border border-border" />
          <span className="flex min-w-0 flex-1 flex-col gap-1.5">
            <Skeleton className="h-6 w-40" />
            <Skeleton className="h-4 w-28" />
          </span>
        </div>
        <span className="flex flex-col gap-1.5">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-[46px] w-full" />
        </span>
        <span className="flex flex-col gap-1.5">
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-[46px] w-full" />
        </span>
        <span className="flex flex-col gap-1.5">
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-[46px] w-full" />
        </span>
        <Skeleton className="h-[50px] w-full" />
      </div>
    </div>
  );
}
