import type { ReactNode } from "react";
import { Skeleton, SkeletonButton, SkeletonTableRows } from "~/components/ui/Skeleton";
import type { SkeletonTableColumn } from "~/components/ui/Skeleton";

/**
 * Shared skeleton builders, one per shared page component. Each one copies the
 * REAL component's wrapper, paddings and fixed heights (PageHeader, the KPI
 * card grid, the admin table card, the auth card…), so a page skeleton is just
 * a few of these assembled with the page's own counts and widths.
 *
 * All of them render inside the layout's own content container (public <main>,
 * PanelShell content, account content column, auth card column) — they never
 * repeat the layout's padding.
 */

/** Copy of PageHeader (app/components/layout/PageHeader.tsx): surface card,
 *  title line (text-xl sm:text-2xl → 28/32px), optional count chip + subtitle,
 *  right-side actions. */
export function SkeletonPanelHeader({
  count = true,
  subtitle = true,
  actions,
}: {
  count?: boolean;
  subtitle?: boolean;
  actions?: ReactNode;
}) {
  return (
    <header
      aria-hidden="true"
      className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 shadow-1 sm:p-6 md:flex-row md:items-center md:justify-between"
    >
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <Skeleton className="h-7 w-44 max-w-full sm:h-8" />
          {count ? <Skeleton className="h-5 w-9 rounded-full" /> : null}
        </div>
        {subtitle ? <Skeleton className="h-4 w-64 max-w-full" /> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

/** The header search action (input w-56 sm:w-64 @38px + a small submit
 *  button), as used by admin/orders, users, products… */
export function SkeletonSearchAction({ inputWidth = "w-56 sm:w-64" }: { inputWidth?: string }) {
  return (
    <span aria-hidden="true" className="flex items-center gap-2">
      <Skeleton className={`h-[38px] ${inputWidth} max-w-full`} />
      <SkeletonButton size="sm" className="w-20" />
    </span>
  );
}

/** KPI/stat cards (admin + vendor dashboards and lists): label, big number,
 *  hint — grid copied per page via `className`. */
export function SkeletonKpis({
  n,
  className = "grid grid-cols-2 gap-3 sm:grid-cols-4",
  cardClassName = "",
}: {
  n: number;
  className?: string;
  cardClassName?: string;
}) {
  return (
    <div aria-hidden="true" className={className}>
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className={`rounded-lg border border-border bg-surface p-3.5 shadow-1 ${cardClassName}`}>
          <Skeleton className="h-4 w-20" />
          <Skeleton className="mt-1 h-7 w-12" />
          <Skeleton className="mt-1 h-3.5 w-24" />
        </div>
      ))}
    </div>
  );
}

/** Filter chip row (account orders/returns/notifications, admin lists):
 *  rounded-md border px-3 py-1.5 text-sm chips → 32px tall. */
export function SkeletonChips({
  widths = ["w-24", "w-20", "w-28", "w-24"],
  className = "flex flex-wrap gap-2",
}: {
  widths?: string[];
  className?: string;
}) {
  return (
    <div aria-hidden="true" className={className}>
      {widths.map((w, i) => (
        <Skeleton key={i} className={`h-8 ${w}`} />
      ))}
    </div>
  );
}

/** Admin status-tab strip (admin/orders): full-width tabs with border-b-2,
 *  px-3.5 py-2.5 text-sm → 42px rows inside the table card. */
export function SkeletonTabs({ widths = ["w-28", "w-24", "w-32", "w-28"] }: { widths?: string[] }) {
  return (
    <div
      aria-hidden="true"
      className="flex gap-1 overflow-hidden border-b border-border bg-surface-alt px-3 pt-2"
    >
      {widths.map((w, i) => (
        <Skeleton key={i} className={`h-[40px] ${w} rounded-b-none`} />
      ))}
    </div>
  );
}

/** The Pagination bar (size-10 page links, centered, gap-1.5) — page 1 state:
 *  five numbered links + a next arrow. */
export function SkeletonPagination() {
  return (
    <div aria-hidden="true" className="mt-5 mb-1 flex items-center justify-center gap-1.5">
      {Array.from({ length: 6 }, (_, i) => (
        <Skeleton key={i} className="size-10 rounded-md" />
      ))}
    </div>
  );
}

/** The admin/vendor table card: rounded-lg border bg-surface shadow-1 with an
 *  optional tab strip, a real-width table skeleton and the pager. */
export function SkeletonPanelTable({
  columns,
  rows,
  minWidth = "",
  tabs,
  pagination = true,
}: {
  columns: SkeletonTableColumn[];
  /** defaults to the page's PER_PAGE, capped at 10 */
  rows?: number;
  minWidth?: string;
  tabs?: string[];
  pagination?: boolean;
}) {
  return (
    <div className="overflow-hidden rounded-lg border border-border bg-surface shadow-1" aria-busy="true">
      {tabs ? <SkeletonTabs widths={tabs} /> : null}
      <SkeletonTableRows columns={columns} rows={rows} minWidth={minWidth} />
      {pagination ? <SkeletonPagination /> : null}
    </div>
  );
}

/** Bare page title (account/admin pages that open with a plain h1:
 *  text-lg → 28px, or text-xl → 32px on sm). */
export function SkeletonPageTitle({ w = "w-48" }: { w?: string }) {
  return <Skeleton className={`h-7 ${w} max-w-full`} aria-hidden="true" />;
}

/** One card row of the account lists (orders/returns/notifications/reviews):
 *  rounded-md border p-4 with a head line + chip + a second meta line. */
export function SkeletonCardRow({
  headWidth = "w-40",
  metaWidth = "w-56",
  chip = true,
}: {
  headWidth?: string;
  metaWidth?: string;
  chip?: boolean;
}) {
  return (
    <div aria-hidden="true" className="rounded-md border border-border bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Skeleton className={`h-5 ${headWidth}`} />
        {chip ? <Skeleton className="h-6 w-20 rounded-md" /> : null}
      </div>
      <Skeleton className={`mt-2 h-4 ${metaWidth} max-w-full`} />
    </div>
  );
}

/** Auth screens: the Card shell (rounded-lg border bg-surface shadow-1) with
 *  p-6 and a gap-4/5 column — the auth layout renders the centered column and
 *  logo, so the skeleton renders only the card. */
export function SkeletonAuthCard({
  maxW = "max-w-md",
  fields = 2,
  gap = "gap-4",
  titleWidth = "w-40",
  extra,
}: {
  maxW?: string;
  fields?: number;
  gap?: string;
  titleWidth?: string;
  /** extra blocks above the fields (divider, google button…) */
  extra?: ReactNode;
}) {
  return (
    <div
      aria-busy="true"
      className={`w-full ${maxW} rounded-lg border border-border bg-surface shadow-1`}
    >
      <div className={`flex flex-col ${gap} p-6`}>
        <Skeleton className={`h-7 ${titleWidth} max-w-full`} />
        {extra}
        {Array.from({ length: fields }, (_, i) => (
          <span key={i} aria-hidden="true" className="flex flex-col gap-1.5">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-[46px] w-full" />
          </span>
        ))}
        <Skeleton className="h-[50px] w-full" />
      </div>
    </div>
  );
}

/** A panel form card: section card with labeled 46px fields in the page's own
 *  grid (`className`, e.g. "grid gap-3 sm:grid-cols-2"). */
export function SkeletonFormCard({
  fields = 4,
  className = "grid gap-3 sm:grid-cols-2",
  footer = true,
  title,
}: {
  fields?: number;
  className?: string;
  footer?: boolean;
  title?: string;
}) {
  return (
    <div aria-busy="true" className="rounded-lg border border-border bg-surface p-4">
      {title ? <Skeleton className="mb-3 h-5 w-40" /> : null}
      <div aria-hidden="true" className={className}>
        {Array.from({ length: fields }, (_, i) => (
          <span key={i} className="flex flex-col gap-1.5">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-[46px] w-full" />
          </span>
        ))}
      </div>
      {footer ? (
        <div aria-hidden="true" className="mt-3 flex justify-end gap-2 border-t border-border pt-3">
          <SkeletonButton size="md" className="w-24" />
          <SkeletonButton size="md" className="w-28" />
        </div>
      ) : null}
    </div>
  );
}
