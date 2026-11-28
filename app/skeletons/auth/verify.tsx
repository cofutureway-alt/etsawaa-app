import { Skeleton } from "~/components/ui/Skeleton";

/**
 * auth/verify.tsx — the Card (max-w-md): title + subtitle, six OTP cells
 * (size-11 sm:size-12), lg block submit, resend row.
 */
export function VerifySkeleton() {
  return (
    <div aria-busy="true" className="w-full max-w-md rounded-lg border border-border bg-surface shadow-1">
      <div className="flex flex-col gap-4 p-6" aria-hidden="true">
        <span className="flex flex-col gap-1.5">
          <Skeleton className="h-7 w-40" />
          <Skeleton className="h-4 w-56 max-w-full" />
        </span>
        <fieldset className="flex flex-col gap-2">
          <Skeleton className="h-4 w-32" />
          <div className="flex justify-center gap-2" dir="ltr">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="size-11 sm:size-12" />
            ))}
          </div>
        </fieldset>
        <Skeleton className="h-[50px] w-full" />
        <span className="flex flex-col items-center gap-2">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-8 w-24" />
        </span>
      </div>
    </div>
  );
}
