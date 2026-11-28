import { Skeleton } from "~/components/ui/Skeleton";

/**
 * auth/register.tsx — the Card (max-w-lg, p-6, gap-4): Google button, divider,
 * names in 2 cols, email, phone, password with strength meter, confirm, terms
 * row, lg block submit.
 */
export function RegisterSkeleton() {
  return (
    <div aria-busy="true" className="w-full max-w-lg rounded-lg border border-border bg-surface shadow-1">
      <div className="flex flex-col gap-4 p-6" aria-hidden="true">
        <span className="flex flex-col gap-1.5">
          <Skeleton className="h-7 w-40" />
          <Skeleton className="h-4 w-64 max-w-full" />
        </span>
        <Skeleton className="h-12 w-full rounded-lg" />
        <div className="relative text-center">
          <span className="absolute inset-x-0 top-1/2 border-t border-border" />
          <Skeleton className="relative z-10 mx-auto h-3.5 w-10" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <span className="flex flex-col gap-1.5">
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-[46px] w-full" />
          </span>
          <span className="flex flex-col gap-1.5">
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-[46px] w-full" />
          </span>
        </div>
        <span className="flex flex-col gap-1.5">
          <Skeleton className="h-4 w-16" />
          <Skeleton className="h-[46px] w-full" />
        </span>
        <span className="flex flex-col gap-1.5">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-[46px] w-full" />
        </span>
        <span className="flex items-center gap-2">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-1 flex-1 rounded-full" />
          ))}
        </span>
        <span className="flex flex-col gap-1.5">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-[46px] w-full" />
        </span>
        <span className="flex items-start gap-2">
          <Skeleton className="mt-0.5 size-4" />
          <span className="flex flex-1 flex-col gap-1.5">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-2/3" />
          </span>
        </span>
        <Skeleton className="h-[50px] w-full" />
      </div>
    </div>
  );
}
