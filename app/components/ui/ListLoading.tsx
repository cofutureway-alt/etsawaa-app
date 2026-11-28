import { useLocation, useNavigation } from "react-router";
import { Skeleton, SkeletonTableRows } from "./Skeleton";

/**
 * True while the CURRENT page reloads for new search params (a filter tab,
 * status chip, search box, sort or page change). Navigations to another page
 * are left to the global route loader.
 */
export function useListLoading(): boolean {
  const navigation = useNavigation();
  const location = useLocation();
  return (
    navigation.state === "loading" &&
    navigation.location?.pathname === location.pathname &&
    navigation.location.search !== location.search
  );
}

/**
 * Table-shaped skeleton shown in place of a list while its filter loads.
 * By default it is borderless — it renders INSIDE the page's own table card,
 * replacing exactly the thead+tbody area (no double border, no size jump).
 * `chrome="toolbar"` / `chrome="plain"` reproduce the page's own card
 * (toolbar strip included) for call sites that replace the whole card.
 */
export function ListSkeleton({
  rows = 6,
  cols = 5,
  chrome,
}: {
  rows?: number;
  cols?: number;
  chrome?: "toolbar" | "plain";
}) {
  const rowsBlock = (
    <SkeletonTableRows
      columns={Array.from({ length: cols }, (_, i) => ({ head: i === 0 ? "w-24" : "w-16", cell: i === 0 ? "w-32" : "w-20" }))}
      rows={rows}
    />
  );
  if (!chrome) {
    return <div role="status" aria-live="polite">{rowsBlock}</div>;
  }
  return (
    <div
      role="status"
      aria-live="polite"
      className="overflow-hidden rounded-lg border border-border bg-surface shadow-1"
    >
      {chrome === "toolbar" ? (
        <div className="flex min-h-12 flex-wrap items-center gap-3 border-b border-border px-4 py-2">
          <Skeleton className="h-[38px] min-w-0 flex-1 rounded-md sm:max-w-xs" />
          <Skeleton className="h-3.5 w-20" />
        </div>
      ) : null}
      {rowsBlock}
    </div>
  );
}
