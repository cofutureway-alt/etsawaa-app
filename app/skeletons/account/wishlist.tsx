import { Skeleton } from "~/components/ui/Skeleton";

/** Account wishlist (account/wishlist.tsx): 2-column rows with a size-20
 *  product image, name, price and buttons. */
export function AccountWishlistSkeleton() {
  return (
    <ul className="grid gap-3 sm:grid-cols-2" aria-busy="true">
      {Array.from({ length: 4 }, (_, i) => (
        <li key={i} aria-hidden="true" className="flex gap-3 rounded-md border border-border bg-surface p-3">
          <Skeleton className="size-20 shrink-0 rounded-md border border-border" />
          <span className="flex min-w-0 flex-1 flex-col gap-1.5">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-20" />
            <Skeleton className="mt-1 h-9 w-32 rounded-md" />
            <Skeleton className="mt-1 h-3.5 w-16" />
          </span>
        </li>
      ))}
    </ul>
  );
}
