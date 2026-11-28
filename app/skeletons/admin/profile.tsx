import { Skeleton } from "~/components/ui/Skeleton";

/** Admin profile (admin/profile.tsx): the route only redirects to the shared
 *  account profile page — its HydrateFallback keeps the same stacked-section
 *  form shape the account profile renders. */
export function AdminProfileSkeleton() {
  return (
    <div className="grid max-w-3xl gap-6" aria-busy="true">
      {Array.from({ length: 3 }, (_, i) => (
        <section key={i} aria-hidden="true" className="rounded-md border border-border bg-surface p-4">
          <Skeleton className="h-5 w-32" />
          <div className="mt-3 flex flex-col gap-3">
            <span className="flex flex-col gap-1.5">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-[46px] w-full" />
            </span>
            <span className="flex flex-col gap-1.5">
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-[46px] w-full" />
            </span>
            <Skeleton className="h-[38px] w-28" />
          </div>
        </section>
      ))}
    </div>
  );
}
