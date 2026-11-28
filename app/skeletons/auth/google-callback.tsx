import { Skeleton } from "~/components/ui/Skeleton";

/**
 * auth/google-callback.tsx — an OAuth hand-off screen that redirects at once:
 * the same centered card shape, a spinner-sized block and a status line.
 */
export function GoogleCallbackSkeleton() {
  return (
    <div aria-busy="true" className="w-full max-w-md rounded-lg border border-border bg-surface shadow-1">
      <div className="flex flex-col items-center gap-3 p-6" aria-hidden="true">
        <Skeleton className="size-8 rounded-full" />
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-3 w-56 max-w-full" />
      </div>
    </div>
  );
}
