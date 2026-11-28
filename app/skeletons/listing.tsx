import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonListing } from "~/components/layout/PageSkeletons";

/**
 * The shared listing body (app/components/catalog/Listing.tsx) — breadcrumbs,
 * title row with the 40px filter/sort controls, the 250px facet sidebar beside
 * the product grid (2 / 3 / 4 columns at 375 / 768 / 1280).
 */
export { SkeletonListing as ListingSkeleton };

/** Category (category.tsx): the listing with the subcategory pill carousel
 *  (h-11 pills, size-8 thumbs) between the title row and the grid. Ad banners
 *  are optional and rare, so the skeleton leaves them out. */
export function CategorySkeleton() {
  return (
    <SkeletonListing
      intro={
        <div className="flex gap-2 overflow-hidden" aria-hidden="true">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-11 w-36 shrink-0 rounded-full" />
          ))}
        </div>
      }
    />
  );
}

/** Brand page (brand.tsx): the rounded-2xl intro card (3/2 logo box up to
 *  220px wide + text column), then the listing. */
export function BrandSkeleton() {
  return (
    <SkeletonListing
      intro={
      <section
        aria-hidden="true"
        className="overflow-hidden rounded-2xl border border-border bg-surface shadow-1"
      >
        <div className="flex flex-col gap-5 p-4 sm:flex-row sm:items-center sm:p-6">
          <Skeleton className="aspect-[3/2] w-full max-w-[220px] rounded-xl border border-border" />
          <span className="flex min-w-0 flex-1 flex-col gap-3">
            <Skeleton className="h-7 w-48" />
            <Skeleton className="h-4 w-full max-w-md" />
            <Skeleton className="h-4 w-2/3" />
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-border px-4 py-3 sm:px-6">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-6 w-24 rounded-full" />
          ))}
        </div>
      </section>
      }
    />
  );
}
