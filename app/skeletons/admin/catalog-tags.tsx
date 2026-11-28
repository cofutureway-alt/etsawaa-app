import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader } from "~/skeletons/parts";

/** Admin tags (admin/catalog/tags.tsx): PageHeader + count, the quick-create
 *  card (two w-56 inputs + button), then the rounded-full chip cloud. */
export function AdminCatalogTagsSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <SkeletonPanelHeader actions={<Skeleton className="h-[38px] w-28 rounded-md" />} />
      <div
        aria-hidden="true"
        className="flex flex-wrap items-end gap-2 rounded-lg border border-border bg-surface p-3"
      >
        <Skeleton className="h-[46px] w-56" />
        <Skeleton className="h-[46px] w-56" />
        <Skeleton className="h-[38px] w-28 rounded-md" />
      </div>
      <ul className="flex flex-wrap gap-2" aria-hidden="true">
        {Array.from({ length: 14 }, (_, i) => (
          <li key={i} className="flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5">
            <Skeleton className={`h-3.5 ${["w-20", "w-16", "w-24", "w-14", "w-20", "w-16"][i % 6]}`} />
            <Skeleton className="size-4 rounded-full" />
          </li>
        ))}
      </ul>
    </div>
  );
}
