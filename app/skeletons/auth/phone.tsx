import { Skeleton } from "~/components/ui/Skeleton";

/**
 * auth/phone.tsx — the Card (max-w-md, p-6, gap-5): step label + title + lead,
 * then the PhoneCodeBox shape: tinted info bar (size-10 disc + masked number),
 * legend, six OTP cells.
 */
export function PhoneSkeleton() {
  return (
    <div aria-busy="true" className="w-full max-w-md rounded-lg border border-border bg-surface shadow-1">
      <div className="flex flex-col gap-5 p-6" aria-hidden="true">
        <span className="flex flex-col gap-1.5">
          <Skeleton className="h-3.5 w-16" />
          <Skeleton className="h-7 w-40" />
          <Skeleton className="h-4 w-64 max-w-full" />
        </span>
        <div className="flex items-center gap-3 rounded-lg bg-surface-tint p-3">
          <Skeleton className="size-10 shrink-0 rounded-full" />
          <span className="flex min-w-0 flex-1 flex-col gap-1.5">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-24" />
          </span>
        </div>
        <fieldset className="flex flex-col gap-2">
          <Skeleton className="h-4 w-32" />
          <div className="flex justify-center gap-2" dir="ltr">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="size-11 sm:size-12" />
            ))}
          </div>
        </fieldset>
      </div>
    </div>
  );
}
