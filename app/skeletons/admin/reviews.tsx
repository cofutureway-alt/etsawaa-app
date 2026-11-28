import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader } from "~/skeletons/parts";

/** Admin reviews moderation (admin/reviews.tsx): PageHeader, the status chip
 *  tabs (mt-3 flex-wrap gap-2, px-3 py-1.5), then the review cards with
 *  rating, body lines, media thumbs and the inline publish/reject forms. */
export function AdminReviewsSkeleton() {
  return (
    <div aria-busy="true">
      <SkeletonPanelHeader count={false} subtitle={false} />
      <nav className="mt-3 flex flex-wrap gap-2" aria-hidden="true">
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className={`h-[38px] ${["w-24", "w-24", "w-20", "w-20", "w-16"][i]} rounded-md`} />
        ))}
      </nav>
      <ul className="mt-3 flex flex-col gap-3" aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => (
          <li key={i} className="rounded-md border border-border bg-surface p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Skeleton className="h-4 w-56 max-w-full" />
              <Skeleton className="h-6 w-24 rounded-md" />
            </div>
            <Skeleton className="mt-2 h-4 w-full" />
            <Skeleton className="mt-1 h-4 w-3/4" />
            <div className="mt-2 flex gap-2">
              {Array.from({ length: 3 }, (_, j) => (
                <Skeleton key={j} className="size-12 rounded-md" />
              ))}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3">
              <Skeleton className="h-[38px] w-24 rounded-md" />
              <Skeleton className="h-[38px] w-56" />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
