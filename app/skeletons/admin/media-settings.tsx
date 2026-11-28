import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader } from "~/skeletons/parts";

/** Admin media settings (admin/media-settings.tsx): PageHeader + the
 *  max-w-2xl form card: 3 kind checkboxes, 7 mime checkboxes, the sm:2 limits
 *  grid, and the two-button footer. */
export function AdminMediaSettingsSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <SkeletonPanelHeader count={false} />
      <div
        aria-hidden="true"
        className="flex max-w-2xl flex-col gap-4 rounded-lg border border-border bg-surface p-4"
      >
        <fieldset className="flex flex-col gap-2">
          <Skeleton className="h-4 w-36" />
          {Array.from({ length: 3 }, (_, i) => (
            <span key={i} className="flex items-center gap-2.5">
              <Skeleton className="size-4" />
              <Skeleton className="h-4 w-48" />
            </span>
          ))}
        </fieldset>
        <fieldset className="flex flex-col gap-2">
          <Skeleton className="h-4 w-44" />
          <div className="grid gap-2 sm:grid-cols-2">
            {Array.from({ length: 7 }, (_, i) => (
              <span key={i} className="flex items-center gap-2.5">
                <Skeleton className="size-4" />
                <Skeleton className="h-4 w-40 max-w-full" />
              </span>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-2">
          {Array.from({ length: 4 }, (_, i) => (
            <span key={i} className="flex flex-col gap-1.5">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-[46px] w-full" />
            </span>
          ))}
        </div>
        <div className="flex items-center justify-between gap-3">
          <Skeleton className="h-3.5 w-32" />
          <span className="flex gap-2">
            <Skeleton className="h-[30px] w-20" />
            <Skeleton className="h-[38px] w-24 rounded-md" />
          </span>
        </div>
      </div>
    </div>
  );
}
