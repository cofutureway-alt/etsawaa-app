import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader } from "~/skeletons/parts";

/** Admin contact thread (admin/contact-thread.tsx, id admin-contact-thread):
 *  back link + PageHeader, then the message card with attachments and
 *  replies beside the sticky 300px status/details rail. */
export function AdminContactThreadSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <Skeleton className="h-4 w-24" aria-hidden="true" />
      <SkeletonPanelHeader count={false} subtitle />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div aria-hidden="true" className="flex flex-col gap-4">
          <article className="rounded-xl border border-border bg-surface p-4 shadow-1">
            <div className="flex flex-col gap-2">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-5/6" />
              <Skeleton className="h-4 w-3/4" />
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
              {Array.from({ length: 3 }, (_, i) => (
                <Skeleton key={i} className="aspect-square w-full rounded-md" />
              ))}
            </div>
          </article>
          <div className="flex flex-col gap-2.5">
            {Array.from({ length: 2 }, (_, i) => (
              <div key={i} className="ms-6 rounded-xl border border-border bg-surface p-3.5">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="mt-1 h-4 w-2/3" />
              </div>
            ))}
          </div>
          <div className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-4 shadow-1">
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-[38px] w-32 self-end rounded-md" />
          </div>
        </div>
        <aside
          aria-hidden="true"
          className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4 lg:sticky lg:top-4 lg:self-start"
        >
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="flex justify-between gap-3">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-4 w-28" />
            </div>
          ))}
          <div className="mt-2 flex flex-col gap-2 border-t border-border pt-3">
            <Skeleton className="h-[38px] w-full rounded-md" />
            <Skeleton className="h-[38px] w-full rounded-md" />
          </div>
        </aside>
      </div>
    </div>
  );
}
