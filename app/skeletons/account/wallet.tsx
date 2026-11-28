import { Skeleton } from "~/components/ui/Skeleton";

/** Account wallet (account/wallet.tsx): title + top-up button, 3 tabs, the
 *  bank-card balance panel (aspect-[1.586/1] max-w-md rounded-2xl p-5), gifts
 *  rows and the ledger list. */
export function AccountWalletSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <div className="flex flex-wrap items-center justify-between gap-3" aria-hidden="true">
        <Skeleton className="h-7 w-24" />
        <Skeleton className="h-10 w-32 rounded-md" />
      </div>
      <div className="flex gap-1 border-b border-border" aria-hidden="true">
        {["w-24", "w-28", "w-32"].map((w, i) => (
          <Skeleton key={i} className={`h-[38px] ${w} rounded-b-none`} />
        ))}
      </div>
      {/* BalanceCard: fixed card ratio, total line, two-column footer */}
      <div
        aria-hidden="true"
        className="mx-auto flex aspect-[1.586/1] w-full max-w-md flex-col justify-between rounded-2xl p-5"
      >
        <span className="flex flex-col gap-1.5">
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-9 w-32" />
        </span>
        <span className="grid grid-cols-2 gap-3 border-t border-border pt-3">
          <span className="flex flex-col gap-1.5">
            <Skeleton className="h-4 w-16" />
            <Skeleton className="h-5 w-20" />
          </span>
          <span className="flex flex-col gap-1.5">
            <Skeleton className="h-4 w-16" />
            <Skeleton className="h-5 w-20" />
          </span>
        </span>
      </div>
      <ul className="flex flex-col gap-2.5" aria-hidden="true">
        {Array.from({ length: 3 }, (_, i) => (
          <li key={i} className="flex items-center gap-3 rounded-2xl border border-border bg-surface p-3.5 shadow-1">
            <Skeleton className="size-10 shrink-0 rounded-xl" />
            <span className="flex min-w-0 flex-1 flex-col gap-1.5">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-3.5 w-24" />
            </span>
            <Skeleton className="h-6 w-16 rounded-full" />
          </li>
        ))}
      </ul>
      <ul
        aria-hidden="true"
        className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface shadow-1"
      >
        {Array.from({ length: 6 }, (_, i) => (
          <li key={i} className="flex items-center gap-3 px-4 py-3">
            <Skeleton className="size-9 shrink-0 rounded-full" />
            <span className="flex min-w-0 flex-1 flex-col gap-1.5">
              <Skeleton className="h-4 w-40 max-w-full" />
              <Skeleton className="h-3.5 w-24" />
            </span>
            <Skeleton className="h-4 w-16" />
          </li>
        ))}
      </ul>
    </div>
  );
}
