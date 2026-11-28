import { Skeleton } from "~/components/ui/Skeleton";

/** Vendor wallet (vendor/wallet.tsx): header + withdraw button, the three
 *  balance cards (lg:[1.4fr_1fr_1fr]; available is the filled action card),
 *  level progress, tab nav, filter chips, then the divided ledger lists. */
export function VendorWalletSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <div className="flex flex-wrap items-end justify-between gap-3" aria-hidden="true">
        <Skeleton className="h-8 w-44" />
        <Skeleton className="h-[38px] w-36 rounded-md" />
      </div>
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)]" aria-hidden="true">
        <div className="rounded-2xl bg-border/40 p-6 shadow-1">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="mt-2 h-9 w-32" />
          <Skeleton className="mt-3 h-3.5 w-40 max-w-full" />
        </div>
        {Array.from({ length: 2 }, (_, i) => (
          <div key={i} className="rounded-2xl border border-border bg-surface p-5 shadow-1">
            <Skeleton className="h-4 w-20" />
            <Skeleton className="mt-2 h-8 w-24" />
            <Skeleton className="mt-3 h-3.5 w-32 max-w-full" />
          </div>
        ))}
      </div>
      <div className="rounded-2xl border border-border bg-surface p-5 shadow-1" aria-hidden="true">
        <div className="flex justify-between"><Skeleton className="h-4 w-36" /><Skeleton className="h-4 w-16" /></div>
        <Skeleton className="mt-2 h-2.5 w-full rounded-full" />
      </div>
      <div className="flex gap-1.5 rounded-xl border border-border bg-surface p-1.5 shadow-1" aria-hidden="true">
        {["w-32", "w-36", "w-28"].map((w, i) => (
          <Skeleton key={i} className={`h-9 ${w} rounded-lg`} />
        ))}
      </div>
      <div className="flex gap-2" aria-hidden="true">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className={`h-9 ${["w-24", "w-28", "w-20", "w-24"][i]} rounded-full`} />
        ))}
      </div>
      <ul
        aria-hidden="true"
        className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface shadow-1"
      >
        {Array.from({ length: 8 }, (_, i) => (
          <li key={i} className="flex items-center gap-3 px-4 py-3">
            <Skeleton className="size-10 shrink-0 rounded-full" />
            <span className="flex min-w-0 flex-1 flex-col gap-1.5">
              <Skeleton className="h-4 w-44 max-w-full" />
              <Skeleton className="h-3.5 w-28" />
            </span>
            <Skeleton className="h-4 w-16" />
          </li>
        ))}
      </ul>
    </div>
  );
}
