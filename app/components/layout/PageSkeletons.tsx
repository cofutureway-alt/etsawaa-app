import type { ReactNode } from "react";
import { Skeleton, SkeletonCard, SkeletonForm, SkeletonProductCard, SkeletonTable } from "~/components/ui/Skeleton";

/**
 * Page-shaped loading screens. Each one copies the grid, column widths and
 * box heights of the real page it stands in for, so when the page arrives
 * nothing moves. They render inside the layout's own <main> container (which
 * already has max-w-page, px-4 and py-6), so they add no outer padding.
 */

function Crumbs() {
  return <Skeleton className="h-4 w-48" />;
}

/** Category / products / search / brand / store listings (Listing.tsx). */
export function SkeletonListing({ intro }: { intro?: ReactNode } = {}) {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <Crumbs />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <Skeleton className="h-7 w-52" />
          <Skeleton className="h-4 w-28" />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-10 w-24 lg:hidden" />
          <Skeleton className="h-10 w-40" />
        </div>
      </div>
      {intro}
      <div className="grid gap-5 lg:grid-cols-[250px_minmax(0,1fr)]">
        <aside className="hidden self-start rounded-lg border border-border bg-surface p-3 lg:block" aria-hidden="true">
          <Skeleton className="mb-3 h-5 w-24" />
          <div className="flex flex-col gap-3">
            {Array.from({ length: 4 }, (_, g) => (
              <div key={g} className="flex flex-col gap-2 border-t border-border pt-3 first:border-t-0 first:pt-0">
                <Skeleton className="h-4 w-28" />
                {Array.from({ length: 4 }, (_, i) => (
                  <Skeleton key={i} className={`h-3.5 ${["w-40", "w-32", "w-36", "w-24"][i]}`} />
                ))}
              </div>
            ))}
          </div>
        </aside>
        <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: 8 }, (_, i) => (
            <li key={i} className="min-w-0">
              <SkeletonProductCard />
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** Product page (product.tsx): 560px gallery beside the buy box. */
export function SkeletonProduct() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <Crumbs />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,560px)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-2">
          <Skeleton className="aspect-square w-full rounded-lg" />
          <div className="grid grid-cols-5 gap-2">
            {Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="aspect-square w-full" />)}
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-3">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-7 w-full" />
          <Skeleton className="h-7 w-3/4" />
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-9 w-44" />
          <div className="flex flex-col gap-2 pt-1">
            <Skeleton className="h-4 w-20" />
            <div className="flex gap-2">
              {Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="size-10 rounded-full" />)}
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <Skeleton className="h-4 w-20" />
            <div className="flex flex-wrap gap-2">
              {Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-10 w-16" />)}
            </div>
          </div>
          <div className="flex gap-2 pt-1">
            <Skeleton className="h-12 w-32" />
            <Skeleton className="h-12 flex-1" />
          </div>
          <div className="grid grid-cols-2 gap-2 pt-1">
            {Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-10 w-full" />)}
          </div>
        </div>
      </div>
      <div className="flex flex-col gap-3">
        <Skeleton className="h-10 w-full max-w-md" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-5/6" />
        <Skeleton className="h-4 w-2/3" />
      </div>
    </div>
  );
}

/** Cart page (cart.tsx): store groups beside the 320px summary. */
export function SkeletonCartPage() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <Crumbs />
      <Skeleton className="h-7 w-24" />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-4">
          {Array.from({ length: 2 }, (_, g) => (
            <div key={g} className="rounded-lg border border-border bg-surface">
              <div className="border-b border-border px-4 py-3">
                <Skeleton className="h-3.5 w-32" />
              </div>
              <ul>
                {Array.from({ length: 2 }, (_, i) => (
                  <li key={i} className="flex gap-3 border-b border-border p-4 last:border-b-0">
                    <Skeleton className="size-20 shrink-0" />
                    <div className="flex min-w-0 flex-1 flex-col gap-2">
                      <Skeleton className="h-4 w-3/4" />
                      <Skeleton className="h-3.5 w-24" />
                      <Skeleton className="h-5 w-20" />
                      <div className="flex items-center gap-2">
                        <Skeleton className="h-9 w-[110px]" />
                        <Skeleton className="size-8" />
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="flex flex-col gap-3 self-start rounded-lg border border-border bg-surface p-4">
          <Skeleton className="h-5 w-28" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-6 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      </div>
    </div>
  );
}

/** Checkout (checkout.tsx): three steps beside the 360px order summary.
 *  The checkout route adds its own max-w-page wrapper, so this does too. */
export function SkeletonCheckout() {
  return (
    <div className="mx-auto flex w-full max-w-page flex-col gap-4 px-4 py-6" aria-busy="true">
      <div className="flex flex-col gap-1.5">
        <Skeleton className="h-6 w-40" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-[1fr_360px]">
        <div className="flex flex-col gap-3">
          <div className="rounded-lg border border-border bg-surface p-4">
            <Skeleton className="mb-4 h-5 w-48" />
            <SkeletonForm fields={4} />
          </div>
          {Array.from({ length: 2 }, (_, i) => (
            <div key={i} className="flex items-center justify-between rounded-lg border border-border bg-surface p-4">
              <Skeleton className="h-5 w-40" />
              <Skeleton className="size-5" />
            </div>
          ))}
        </div>
        <div className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4">
          <Skeleton className="h-5 w-28" />
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="flex items-center gap-2.5">
              <Skeleton className="size-11 shrink-0" />
              <div className="flex flex-1 flex-col gap-1.5">
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-3 w-1/3" />
              </div>
            </div>
          ))}
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-6 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      </div>
    </div>
  );
}

/** Home (home.tsx): 250px category panel beside the banner, then rows. */
export function SkeletonHome() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <div className="grid gap-2 min-[1100px]:grid-cols-[250px_minmax(0,1fr)]">
        <Skeleton className="hidden h-[360px] w-full rounded-lg min-[1100px]:block" />
        <Skeleton className="aspect-[16/7] w-full rounded-lg min-[1100px]:aspect-auto min-[1100px]:h-[360px]" />
      </div>
      {/* the five service tiles show from md up only (home.tsx: hidden md:grid) */}
      <ul className="hidden md:grid md:grid-cols-5 md:gap-2">
        {Array.from({ length: 5 }, (_, i) => (
          <li key={i} className="flex h-16 items-center gap-2 rounded-lg border border-border bg-surface p-3">
            <Skeleton className="size-8 shrink-0 rounded-full" />
            <span className="flex flex-1 flex-col gap-1.5">
              <Skeleton className="h-3.5 w-20" />
              <Skeleton className="h-3 w-full" />
            </span>
          </li>
        ))}
      </ul>
      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <Skeleton className="h-6 w-28" />
          <Skeleton className="h-4 w-16" />
        </div>
        <div className="grid grid-cols-4 gap-2 md:grid-cols-8">
          {Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className={`h-14 w-full ${i >= 4 ? "hidden md:block" : ""}`} />)}
        </div>
      </section>
      {Array.from({ length: 1 }, (_, s) => (
        <section key={s} className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <Skeleton className="h-6 w-44" />
            <Skeleton className="h-4 w-16" />
          </div>
          <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-5">
            {Array.from({ length: 5 }, (_, i) => (
              <li key={i} className={`min-w-0 ${i >= 2 ? "hidden sm:block" : ""} ${i >= 3 ? "sm:hidden md:block" : ""}`}>
                <SkeletonProductCard />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** Account pages: title + cards (the account layout keeps its sidebar). */
export function SkeletonAccount() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <Skeleton className="h-7 w-48" />
      <SkeletonCard />
      <SkeletonCard />
    </div>
  );
}

/** Admin / vendor list pages: title + toolbar + table. */
export function SkeletonPanelList() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Skeleton className="h-7 w-48" />
        <Skeleton className="h-10 w-32" />
      </div>
      <div className="flex flex-wrap gap-2">
        <Skeleton className="h-10 w-64 max-w-full" />
        <Skeleton className="h-10 w-36" />
      </div>
      <SkeletonTable rows={8} cols={5} />
    </div>
  );
}

/** Admin / vendor settings forms: title + form card. */
export function SkeletonPanelForm() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <Skeleton className="h-7 w-48" />
      <div className="rounded-lg border border-border bg-surface p-4">
        <SkeletonForm fields={6} />
      </div>
    </div>
  );
}
