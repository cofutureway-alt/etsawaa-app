import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader } from "~/skeletons/parts";

/** Admin blog (admin/blog.tsx): PageHeader + count + new post, the quick-add
 *  category chips, then the post rows (h-[34px] w-16 cover + title + toggles).
 *  The PostEditor replaces the whole page when open — the list state is what
 *  a navigation lands on. */
export function AdminBlogSkeleton() {
  return (
    <div aria-busy="true">
      <SkeletonPanelHeader actions={<Skeleton className="h-[38px] w-36 rounded-md" />} />
      <section className="mt-3" aria-hidden="true">
        <Skeleton className="h-5 w-32" />
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <Skeleton className="h-[46px] w-40 rounded-md" />
          <Skeleton className="h-[46px] w-40 rounded-md" />
          <Skeleton className="h-[38px] w-24 rounded-md" />
        </div>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className={`h-8 ${["w-24", "w-20", "w-28", "w-24", "w-20"][i]} rounded-full`} />
          ))}
        </div>
      </section>
      <section className="mt-5" aria-hidden="true">
        <Skeleton className="h-5 w-24" />
        <ul className="mt-2 flex flex-col divide-y divide-border rounded-md border border-border bg-surface">
          {Array.from({ length: 8 }, (_, i) => (
            <li key={i} className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3">
              <Skeleton className="h-[34px] w-16 shrink-0 rounded" />
              <Skeleton className="h-4 w-56 max-w-full" />
              <Skeleton className="ms-auto h-6 w-16 rounded-md" />
              <Skeleton className="h-6 w-16 rounded-md" />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
