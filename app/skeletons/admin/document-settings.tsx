import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader } from "~/skeletons/parts";

/** Admin document settings (admin/document-settings.tsx): PageHeader + one
 *  settings card: copies grid (sm:2 lg:4), paper selects (sm:grid-cols-3),
 *  header/footer textareas (sm:grid-cols-2), footer actions. */
export function AdminDocumentSettingsSkeleton() {
  return (
    <div aria-busy="true">
      <SkeletonPanelHeader count={false} />
      <div className="mt-3 rounded-lg border border-border bg-surface shadow-1" aria-hidden="true">
        <div className="border-b border-border p-4"><Skeleton className="h-5 w-48" /></div>
        <div className="flex flex-col gap-4 p-4">
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-[46px] w-full rounded-md" />
            ))}
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            {Array.from({ length: 3 }, (_, i) => (
              <Skeleton key={i} className="h-[46px] w-full rounded-md" />
            ))}
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className={i < 4 ? "h-[46px] w-full rounded-md" : "h-16 w-full rounded-md"} />
            ))}
          </div>
          <div className="flex items-center gap-3 border-t border-border pt-3">
            <Skeleton className="size-4" />
            <Skeleton className="h-4 w-40" />
            <Skeleton className="ms-auto h-[38px] w-24 rounded-md" />
          </div>
        </div>
      </div>
    </div>
  );
}
