import { Skeleton } from "~/components/ui/Skeleton";

/**
 * not-found.tsx — the route component never renders (the loader always throws
 * the 404 and root's ErrorBoundary draws the page). Its HydrateFallback only
 * appears in a hydration edge case, so it keeps the same minimal centered
 * column the standalone error page uses.
 */
export function NotFoundSkeleton() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center" aria-busy="true">
      <span aria-hidden="true" className="flex flex-col items-center gap-3">
        <Skeleton className="h-12 w-40" />
        <Skeleton className="h-10 w-24" />
        <Skeleton className="h-6 w-56" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </span>
    </div>
  );
}
