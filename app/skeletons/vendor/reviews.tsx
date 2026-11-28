import { Skeleton } from "~/components/ui/Skeleton";

/** Vendor reviews (vendor/reviews.tsx): bare root — header row (h1 + average
 *  chip), then review cards (rounded-md border p-3, product line, body lines,
 *  media thumbs). */
export function VendorReviewsSkeleton() {
  return (
    <div aria-busy="true">
      <div className="flex flex-wrap items-center gap-3" aria-hidden="true">
        <Skeleton className="h-7 w-36" />
        <Skeleton className="h-9 w-32 rounded-md" />
      </div>
      <ul className="mt-4 flex flex-col gap-2" aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => (
          <li key={i} className="rounded-md border border-border bg-surface p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Skeleton className="h-4 w-48 max-w-full" />
              <Skeleton className="h-4 w-24" />
            </div>
            <Skeleton className="mt-1.5 h-4 w-full" />
            <Skeleton className="mt-1 h-4 w-2/3" />
            <div className="mt-2 flex gap-2">
              {Array.from({ length: 3 }, (_, j) => (
                <Skeleton key={j} className="size-12 rounded-md" />
              ))}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
