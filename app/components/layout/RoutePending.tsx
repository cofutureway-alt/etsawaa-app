import { useEffect, useState, type ReactNode } from "react";
import { matchRoutes, useLocation, useMatches, useNavigation } from "react-router";
import { SkeletonForm } from "~/components/ui/Skeleton";
import { getSkeletonForRouteId } from "~/skeletons/registry";
import { AccountShellSkeleton, AuthShellSkeleton } from "~/skeletons/shells";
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
 * result: 119 route files export `HydrateFallback` and a user rarely sees one.
 *
 * This wrapper sits once around `<Outlet/>` per layout and watches
 * `useNavigation()` instead. The destination route of the pending navigation
 * is resolved against the client route manifest
 * (`window.__reactRouterManifest`) with `matchRoutes`, and the DEEPEST matched
 * route id that has a registry entry (app/skeletons/registry.tsx) wins — so
 * every page renders its own faithful skeleton, not a generic guess. When
 * nothing matches, the legacy path-based shapes below stay as the fallback.
 *
 * Dev-only comparison mode (import.meta.env.DEV, absent from production):
 *  - `?__skeleton=overlay` renders the current route's skeleton absolutely
 *    positioned over the real page at 50% opacity, aligned to the same
 *    container, for pixel-comparing the two.
 *  - `?__skeleton=only` renders only the skeleton.
 */

interface ManifestRoute {
  id: string;
  path?: string;
  index?: boolean;
  parentId?: string;
}

interface ManifestRouteObject {
  id: string;
  path?: string;
  index?: boolean;
  children?: ManifestRouteObject[];
}

/** The client route manifest rebuilt as the tree matchRoutes expects. */
// Lazy route discovery adds routes to the manifest while the user browses,
// so the tree is rebuilt whenever the number of known routes changes.
let cachedTree: ManifestRouteObject[] | null | undefined;
let cachedCount = -1;

function manifestTree(): ManifestRouteObject[] | null {
  if (typeof window === "undefined") {
    // server render (dev ?__skeleton modes) — no client manifest there
    cachedTree = null;
    return null;
  }
  const manifest = (
    window as unknown as {
      __reactRouterManifest?: { routes?: Record<string, ManifestRoute> };
    }
  ).__reactRouterManifest;
  const routes = manifest?.routes;
  if (!routes) {
    cachedTree = null;
    return null;
  }
  const count = Object.keys(routes).length;
  if (cachedTree && count === cachedCount) return cachedTree;
  cachedCount = count;
  const nodes = new Map<string, ManifestRouteObject>();
  for (const route of Object.values(routes)) {
    nodes.set(route.id, { id: route.id, path: route.path, index: route.index });
  }
  const roots: ManifestRouteObject[] = [];
  for (const route of Object.values(routes)) {
    const node = nodes.get(route.id);
    const parent = route.parentId ? nodes.get(route.parentId) : undefined;
    if (node && parent) (parent.children ??= []).push(node);
    else if (node) roots.push(node);
  }
  cachedTree = roots;
  return roots;
}

/** Route ids matched by a path, outermost first ([] when unknown). */
function matchedIds(pathname: string): string[] {
  const tree = manifestTree();
  if (!tree) return [];
  try {
    const matches = matchRoutes(tree as unknown as Parameters<typeof matchRoutes>[0], pathname);
    return (matches ?? []).map((m) => (m.route as { id?: string }).id ?? "").filter(Boolean);
  } catch {
    return [];
  }
}

/** Deepest matched route id that has a registered skeleton, else null. */
function registeredSkeletonFor(ids: string[]) {
  for (const id of [...ids].reverse()) {
    const Skeleton = getSkeletonForRouteId(id);
    if (Skeleton) return Skeleton;
  }
  return null;
}

/**
 * Layouts nested inside the public frame that have their OWN RoutePending.
 * Only one RoutePending may draw a skeleton for a navigation: when the target
 * stays inside one of these and it is already on screen, the outer one steps
 * aside; when it is not on screen yet, the outer one draws its shell around
 * the page skeleton (centered auth column, account sidebar).
 */
const NESTED_SHELLS: readonly string[] = ["layouts/auth", "account-shell"];

function wrapShell(ids: string[], own: string | undefined, path: string, page: ReactNode) {
  let out = page;
  if (own !== "account-shell" && ids.includes("account-shell")) out = <AccountShellSkeleton>{out}</AccountShellSkeleton>;
  if (own !== "layouts/auth" && ids.includes("layouts/auth")) {
    out = <AuthShellSkeleton login={/\/auth\/login\/?$/.test(path)}>{out}</AuthShellSkeleton>;
  }
  return out;
}

export function RoutePending({ children, layout }: { children: ReactNode; layout?: string }) {
  const nav = useNavigation();
  const loc = useLocation();
  const mounted = useMatches().map((m) => m.id);
  // a nested layout below this one that is on screen now owns its pages
  const deferTo = (ids: string[]) => NESTED_SHELLS.some((n) => n !== layout && ids.includes(n) && mounted.includes(n));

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

  // Dev-only comparison mode — the query param never reaches this code in a
  // production bundle (the whole branch is compiled out with DEV).
  const devMode = import.meta.env.DEV
    ? (new URLSearchParams(loc.search).get("__skeleton") ?? "")
    : "";

  if (devMode && deferTo(mounted)) return <>{children}</>;
  if (devMode === "only") {
    return <CurrentSkeleton />;
  }
  if (devMode === "overlay") {
    return (
      <div className="relative">
        {children}
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 z-40 opacity-50">
          <CurrentSkeleton />
        </div>
      </div>
    );
  }

  if (!pending || !slow) return <>{children}</>;
  const path = nav.location?.pathname ?? "";
  const ids = matchedIds(path);
  // leaving this nested layout: the outer RoutePending draws the skeleton
  if (layout && NESTED_SHELLS.includes(layout) && !ids.includes(layout)) return <>{children}</>;
  if (deferTo(ids)) return <>{children}</>;
  return wrapShell(ids, layout, path, <PendingFor path={path} ids={ids} />);
}

/** Dev comparison mode: the skeleton of the CURRENT route, resolved from the
 *  live matches (server-safe — useMatches works during SSR too, so the
 *  ?__skeleton HTML matches what hydrates). */
function CurrentSkeleton() {
  const matches = useMatches();
  const reversed = [...matches].reverse();
  for (const match of reversed) {
    const Skeleton = getSkeletonForRouteId(match.id);
    if (Skeleton) return <Skeleton />;
  }
  return null;
}

/** Pick the skeleton that copies the destination page's real layout: first by
 *  the destination route id via the registry, then the legacy URL shapes. */
function PendingFor({ path, ids }: { path: string; ids: string[] }) {
  const Registered = registeredSkeletonFor(ids);
  if (Registered) return <Registered />;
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
