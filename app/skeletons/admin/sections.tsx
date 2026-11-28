import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader } from "~/skeletons/parts";

/** Admin settings sections (admin/sections.tsx, id admin-settings-sections):
 *  integrations card (md:grid-cols-2 rows), then the xl:grid-cols-2 grid of
 *  setting cards each with its own field form and footer. */
export function AdminSettingsSectionsSkeleton() {
  return (
    <div aria-busy="true">
      <SkeletonPanelHeader count={false} />
      <div className="mt-4 flex flex-col gap-4">
        <div className="rounded-lg border border-border bg-surface shadow-1" aria-hidden="true">
          <div className="border-b border-border p-4"><Skeleton className="h-5 w-40" /></div>
          <ul className="grid gap-3 p-4 md:grid-cols-2">
            {Array.from({ length: 4 }, (_, i) => (
              <li key={i} className="flex gap-3 rounded-md border border-border p-3">
                <Skeleton className="mt-1 size-2.5 shrink-0 rounded-full" />
                <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <Skeleton className="h-4 w-36" />
                  <Skeleton className="h-3.5 w-48 max-w-full" />
                </span>
                <Skeleton className="h-5 w-14 rounded-full" />
              </li>
            ))}
          </ul>
        </div>
        <div className="grid gap-4 xl:grid-cols-2">
          {Array.from({ length: 6 }, (_, c) => (
            <div key={c} aria-hidden="true" className="rounded-lg border border-border bg-surface shadow-1">
              <div className="border-b border-border p-4"><Skeleton className="h-5 w-44" /></div>
              <div className="flex flex-col gap-3 p-4">
                <div className={c % 2 === 0 ? "grid grid-cols-2 gap-3" : "grid gap-3 sm:grid-cols-2"}>
                  {Array.from({ length: 4 }, (_, i) => (
                    <span key={i} className="flex flex-col gap-1.5">
                      <Skeleton className="h-4 w-24" />
                      <Skeleton className="h-[38px] w-full rounded-md" />
                    </span>
                  ))}
                </div>
                <div className="flex items-center gap-3 border-t border-border pt-3">
                  <Skeleton className="size-4" />
                  <Skeleton className="h-4 w-40" />
                  <Skeleton className="ms-auto h-[38px] w-24 rounded-md" />
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
