import { Skeleton } from "~/components/ui/Skeleton";

/**
 * auth/login.tsx — the centered Card (max-w-md, p-6, gap-4): phone + password
 * fields, lg block submit, OrDivider, Google button (min-h-12).
 */
export function LoginSkeleton() {
  return (
    <div aria-busy="true" className="w-full max-w-md rounded-lg border border-border bg-surface shadow-1">
      <div className="flex flex-col gap-4 p-6" aria-hidden="true">
        <Skeleton className="h-7 w-36" />
        <span className="flex flex-col gap-1.5">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-[46px] w-full" />
        </span>
        <span className="flex flex-col gap-1.5">
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-[46px] w-full" />
        </span>
        <Skeleton className="h-4 w-28" />
        <Skeleton className="h-[50px] w-full" />
        <div className="relative text-center">
          <span className="absolute inset-x-0 top-1/2 border-t border-border" />
          <Skeleton className="relative z-10 mx-auto h-3.5 w-10" />
        </div>
        <Skeleton className="h-12 w-full rounded-lg" />
        <Skeleton className="mx-auto h-4 w-52" />
      </div>
    </div>
  );
}
