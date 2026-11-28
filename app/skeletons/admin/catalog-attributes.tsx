import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader, SkeletonPagination } from "~/skeletons/parts";

/** Admin attributes (admin/catalog/attributes.tsx): the LeafPicker landing —
 *  PageHeader (type count), the search field, the leaf grid (1/2/3 cols,
 *  px-3 py-2.5 cards) and the pager. */
export function AdminCatalogAttributesSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <SkeletonPanelHeader count={false} />
      <Skeleton className="h-[46px] w-full rounded-md" aria-hidden="true" />
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3" aria-hidden="true">
        {Array.from({ length: 12 }, (_, i) => (
          <li key={i} className="flex w-full items-center justify-between gap-2 rounded-md border border-border bg-surface px-3 py-2.5">
            <Skeleton className="h-4 w-3/4 max-w-full" />
            <Skeleton className="size-5 shrink-0 rounded-full" />
          </li>
        ))}
      </ul>
      <SkeletonPagination />
    </div>
  );
}
