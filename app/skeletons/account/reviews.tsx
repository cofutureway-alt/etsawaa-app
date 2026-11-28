import { Skeleton } from "~/components/ui/Skeleton";

/** Account reviews (account/reviews.tsx): review cards — product line +
 *  rating, title, body lines, media thumbs, an edit disclosure. */
export function AccountReviewsSkeleton() {
  return (
    <ul className="flex flex-col gap-3" aria-busy="true">
      {Array.from({ length: 5 }, (_, i) => (
        <li key={i} aria-hidden="true" className="rounded-md border border-border bg-surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Skeleton className="h-4 w-48 max-w-full" />
            <span className="flex items-center gap-2">
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-5 w-12 rounded-md" />
            </span>
          </div>
          <Skeleton className="mt-2 h-4 w-56 max-w-full" />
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
  );
}
