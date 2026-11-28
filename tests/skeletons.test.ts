import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import routesConfig from "../app/routes.ts";
import { skeletonRegistry } from "../app/skeletons/registry.tsx";

/**
 * H-24 — every PAGE route must have a faithful loading skeleton:
 *  1. a registry entry (RoutePending resolves the destination route id from
 *     the client manifest and renders the registered skeleton), and
 *  2. a HydrateFallback export in the route file that renders that same
 *     skeleton for the first paint.
 * Print pages (order-print, packaging-print) and API/resource routes (.ts
 * files) are exempt — they render documents or JSON, not page chrome.
 */

/** Files that render a document response or are layout shells, not pages. */
const EXEMPT_FILES = new Set([
  "routes/order-print.tsx",
  "routes/packaging-print.tsx",
  "layouts/public.tsx",
  "layouts/auth.tsx",
  "layouts/account.tsx",
  "layouts/vendor.tsx",
  "layouts/admin.tsx",
]);

interface RouteEntry {
  file?: string;
  id?: string;
  children?: RouteEntry[];
}

function pageRoutes(): Array<{ id: string; file: string }> {
  const pages: Array<{ id: string; file: string }> = [];
  const walk = (entries: RouteEntry[]) => {
    for (const entry of entries) {
      if (!entry.file) continue;
      if (entry.children) walk(entry.children);
      if (!entry.file.endsWith(".tsx")) continue; // resource routes (.ts)
      if (EXEMPT_FILES.has(entry.file)) continue; // print documents
      // React Router framework mode: the route id is the file path without
      // extension unless the route config sets a custom id.
      pages.push({ id: entry.id ?? entry.file.replace(/\.tsx$/, ""), file: entry.file });
    }
  };
  walk(routesConfig as RouteEntry[]);
  return pages;
}

test("every page route has a registry entry (RoutePending) ", () => {
  const missing = pageRoutes().filter(({ id }) => !(id in skeletonRegistry));
  assert.deepEqual(
    missing.map(({ id }) => id),
    [],
    "page routes without a registered skeleton — add app/skeletons/<group>.tsx + registry entry",
  );
});

test("every page route file exports HydrateFallback rendering its own skeleton", () => {
  const problems: string[] = [];
  for (const { id, file } of pageRoutes()) {
    const source = readFileSync(new URL(`../app/${file}`, import.meta.url), "utf8");
    if (!/export function HydrateFallback/.test(source) && !/export const HydrateFallback/.test(source)) {
      problems.push(`${id}: ${file} has no HydrateFallback export`);
    }
  }
  assert.deepEqual(problems, [], "page routes without HydrateFallback");
});

test("every registered skeleton id belongs to a real route", () => {
  // Custom-id routes register BOTH spellings (the manifest may carry either),
  // so both the custom id and the file-path id are valid registry keys.
  const routeIds = new Set<string>();
  for (const { id, file } of pageRoutes()) {
    routeIds.add(id);
    routeIds.add(file.replace(/\.tsx$/, ""));
  }
  const extra = Object.keys(skeletonRegistry).filter((id) => !routeIds.has(id));
  assert.deepEqual(
    extra,
    [],
    "registry keys that no longer match any route (stale entries)",
  );
});
