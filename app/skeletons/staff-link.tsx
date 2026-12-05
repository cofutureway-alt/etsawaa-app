import { Skeleton } from "~/components/ui/Skeleton";

/** staff-link.tsx — max-w-lg (py-10): one card with the title, the account box and the confirm button. */
export function StaffLinkSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-4 px-4 py-10" aria-busy="true">
      <section aria-hidden="true" className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-6">
        <Skeleton className="h-8 w-64 max-w-full" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-5/6" />
        <Skeleton className="h-20 w-full" />
        <Skeleton className="h-11 w-36" />
      </section>
    </div>
  );
}
