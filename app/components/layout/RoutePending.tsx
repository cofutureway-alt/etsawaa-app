import { useEffect, useState, type ReactNode } from "react";
import { useLocation, useNavigation } from "react-router";
import { SkeletonForm } from "~/components/ui/Skeleton";
import {
  SkeletonAccount, SkeletonCartPage, SkeletonCheckout, SkeletonHome, SkeletonListing,
  SkeletonPanelForm, SkeletonPanelList, SkeletonProduct,
} from "./PageSkeletons";
/**
 * Renders a page-shaped skeleton while a client-side navigation is in flight.
 *
 * Why this exists: `HydrateFallback` is only consulted during the FIRST
 * hydration, when the router has no data for the initial match. React Router
 * hard-sets `renderFallback: false` on every completed navigation
 * (`completeNavigation` in the router source), and this app runs with
 * `ssr: true`, so the initial document always ships hydration data. The
 * result: 91 route files export `HydrateFallback` and a user never sees one.
 * The only pending UI today is a 2px bar.
 *
 * This wrapper sits once around `<Outlet/>` per layout and watches
 * `useNavigation()` instead — the same signal `Listing` already uses for its
 * product grid, generalised to every page.
 */
export function RoutePending({ children }: { children: ReactNode }) {
  const nav = useNavigation();
  const loc = useLocation();

  // Only a real route change counts: not a fetcher submit (buttons show their
  // own loading state), and not a same-path revalidation.
  const pending =
    nav.state === "loading" &&
    nav.location !== undefined &&
    nav.location.pathname !== loc.pathname;

  // A fast page change keeps the current page on screen; the skeleton only
  // appears when loading takes long enough to notice (no flash).
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!pending) {
      setSlow(false);
      return;
    }
    const timer = window.setTimeout(() => setSlow(true), 220);
    return () => window.clearTimeout(timer);
  }, [pending]);

  if (!pending || !slow) return <>{children}</>;
  return <PendingFor path={nav.location?.pathname ?? ""} />;
}

/** Pick the skeleton that copies the destination page's real layout. */
function PendingFor({ path }: { path: string }) {
  const rest = path.replace(/^\/(ar|en)(?=\/|$)/, "") || "/";
  if (rest.includes("/oauth") || rest.startsWith("/auth/")) return <SkeletonForm fields={4} />;
  if (/^\/(admin|vendor)\b/.test(rest)) {
    if (/\/(settings|sections|profile|document-settings|media-settings)\b/.test(rest) || /\/(new|edit)\b/.test(rest)) {
      return <SkeletonPanelForm />;
    }
    return <SkeletonPanelList />;
  }
  if (rest.startsWith("/account")) return <SkeletonAccount />;
  if (rest === "/") return <SkeletonHome />;
  if (rest.startsWith("/product/")) return <SkeletonProduct />;
  if (rest.startsWith("/cart")) return <SkeletonCartPage />;
  if (rest.startsWith("/checkout")) return <SkeletonCheckout />;
  if (/^\/(products|category|search|brand|store)\b/.test(rest)) return <SkeletonListing />;
  if (/^\/(vendors|brands)\b/.test(rest)) return <SkeletonListing />;
  return <SkeletonAccount />;
}
