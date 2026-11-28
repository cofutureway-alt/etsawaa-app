import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader } from "~/skeletons/parts";

/** Vendor media library (vendor/media.tsx): PageHeader + the 240px folder
 *  sidebar beside the media grid (3 / 3 / 5 columns; square thumbs on
 *  phones, h-24 on sm+). */
export function VendorMediaSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <SkeletonPanelHeader count={false} />
      <div className="grid gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
        <aside aria-hidden="true" className="flex flex-col gap-3">
          <div className="rounded-lg border border-dashed border-border bg-surface p-3">
            <Skeleton className="h-8 w-8 rounded-full" />
            <Skeleton className="mt-2 h-4 w-32" />
          </div>
          <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-surface p-3">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className={`h-8 ${["w-full", "w-5/6", "w-4/6", "w-5/6", "w-3/6", "w-4/6"][i]} rounded-md`} />
            ))}
          </div>
        </aside>
        <section aria-hidden="true" className="flex flex-col gap-3">
          <Skeleton className="h-10 w-full max-w-sm rounded-md" />
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-3 sm:gap-2.5 lg:grid-cols-5">
            {Array.from({ length: 15 }, (_, i) => (
              <li key={i}>
                <Skeleton className="aspect-square w-full rounded-md sm:aspect-auto sm:h-24" />
                <div className="px-1 py-1.5"><Skeleton className="h-3 w-4/5" /></div>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
