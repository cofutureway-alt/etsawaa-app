import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader } from "~/skeletons/parts";

/** Admin levels (admin/levels.tsx): PageHeader + count + evaluate/new
 *  buttons, then the level cards (stacked on phones, sm:flex-row rows) with
 *  goal chips in an sm:grid-cols-2 split, and the divided history card. */
export function AdminLevelsSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <SkeletonPanelHeader
        actions={
          <>
            <Skeleton className="h-[38px] w-36 rounded-md" />
            <Skeleton className="h-[38px] w-32 rounded-md" />
          </>
        }
      />
      <ol className="flex flex-col gap-3" aria-hidden="true">
        {Array.from({ length: 3 }, (_, i) => (
          <li key={i} className="relative flex flex-col gap-4 rounded-lg border border-border bg-surface p-4 shadow-1 sm:flex-row sm:items-start sm:p-5">
            <span className="flex shrink-0 items-center gap-3">
              <Skeleton className="size-11 shrink-0 rounded-full" />
              <span className="flex flex-col gap-1.5"><Skeleton className="h-5 w-36" /><Skeleton className="h-5 w-20 rounded-full" /></span>
            </span>
            <div className="grid min-w-0 flex-1 gap-3 sm:grid-cols-2">
              {Array.from({ length: 2 }, (_, c) => (
                <div key={c} className="flex flex-col gap-2">
                  <Skeleton className="h-3.5 w-24" />
                  <div className="flex flex-wrap gap-1.5">
                    {Array.from({ length: 3 }, (_, j) => (
                      <Skeleton key={j} className="h-7 w-32 rounded-full" />
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <Skeleton className="h-[38px] w-24 rounded-md" />
          </li>
        ))}
      </ol>
      <section className="rounded-lg border border-border bg-surface shadow-1" aria-hidden="true">
        <div className="border-b border-border px-4 py-3"><Skeleton className="h-5 w-36" /></div>
        <ul className="divide-y divide-border">
          {Array.from({ length: 4 }, (_, i) => (
            <li key={i} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
              <Skeleton className="h-3.5 w-44" />
              <Skeleton className="h-3.5 w-28" />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
