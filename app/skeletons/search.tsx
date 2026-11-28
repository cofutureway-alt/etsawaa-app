import { SkeletonListing } from "~/components/layout/PageSkeletons";

/** search.tsx with a query renders the shared Listing (the empty-query state
 *  is a one-box page; navigations in flight normally carry ?q=). */
export function SearchSkeleton() {
  return <SkeletonListing />;
}
