import { Skeleton } from "~/components/ui/Skeleton";

/**
 * auth/forgot.tsx — the Card (max-w-md): the default "request" state copies
 * the title + subtitle + phone field + robot check + lg block submit.
 */
export function ForgotSkeleton() {
  return (
    <div aria-busy="true" className="w-full max-w-md rounded-lg border border-border bg-surface shadow-1">
      <div className="flex flex-col gap-4 p-6" aria-hidden="true">
        <span className="flex flex-col gap-1.5">
          <Skeleton className="h-7 w-44" />
          <Skeleton className="h-4 w-64 max-w-full" />
        </span>
        <span className="flex flex-col gap-1.5">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-[46px] w-full" />
        </span>
        <Skeleton className="h-[50px] w-full" />
        <Skeleton className="h-[50px] w-full" />
      </div>
    </div>
  );
}
