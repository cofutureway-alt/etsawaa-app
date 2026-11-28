import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader } from "~/skeletons/parts";

/** Admin packaging catalog (admin/packaging.tsx, id admin-packaging):
 *  PageHeader + count + the catalog/orders links, then the sm:2 xl:3 item
 *  card grid with size-20 image boxes. */
export function AdminPackagingSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <SkeletonPanelHeader
        actions={
          <>
            <Skeleton className="h-[38px] w-32 rounded-md" />
            <Skeleton className="h-[38px] w-32 rounded-md" />
          </>
        }
      />
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => (
          <li key={i} className="flex gap-3 rounded-lg border border-border bg-surface p-3 shadow-1">
            <Skeleton className="size-20 shrink-0 rounded-md border border-border" />
            <span className="flex min-w-0 flex-1 flex-col gap-1.5">
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="h-4 w-20" />
              <Skeleton className="mt-auto h-[30px] w-16" />
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
