import { Skeleton } from "~/components/ui/Skeleton";

/** Admin customer wallet (admin/customer-wallets_.$id.tsx, id
 *  admin-customer-wallet): header + adjust/gift buttons, 3 KPI tiles,
 *  the divided gifts list and the 4-column ledger table (th p-3). */
export function AdminCustomerWalletDetailSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <div className="flex flex-wrap items-end justify-between gap-3" aria-hidden="true">
        <span className="flex flex-col gap-1">
          <Skeleton className="h-7 w-48" />
          <Skeleton className="h-3.5 w-64 max-w-full" />
        </span>
        <span className="flex gap-2">
          <Skeleton className="h-[30px] w-24" />
          <Skeleton className="h-[30px] w-24" />
        </span>
      </div>
      <dl className="grid gap-3 sm:grid-cols-3" aria-hidden="true">
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className={`rounded-lg border bg-surface p-4 shadow-1 ${i === 0 ? "border-t-[3px] border-t-action border-border" : "border-border"}`}>
            <Skeleton className="h-3.5 w-28" />
            <Skeleton className="mt-1.5 h-7 w-20" />
            <Skeleton className="mt-1 h-3 w-32 max-w-full" />
          </div>
        ))}
      </dl>
      <section className="flex flex-col gap-3" aria-hidden="true">
        <Skeleton className="h-5 w-24" />
        <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface shadow-1">
          {Array.from({ length: 4 }, (_, i) => (
            <li key={i} className="flex items-center justify-between gap-3 px-4 py-3">
              <Skeleton className="h-3.5 w-40 max-w-full" />
              <Skeleton className="h-3.5 w-16" />
            </li>
          ))}
        </ul>
      </section>
      <div className="overflow-x-auto rounded-lg border border-border bg-surface shadow-1" aria-hidden="true">
        <table className="w-full text-sm">
          <thead className="border-b border-border bg-surface-tint/50">
            <tr>
              {["w-28", "w-44", "w-20", "w-20"].map((w, i) => (
                <th key={i} className={`p-3 ${i === 3 ? "text-end" : "text-start"}`}><Skeleton className={`h-3 ${w}`} /></th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {Array.from({ length: 8 }, (_, r) => (
              <tr key={r}>
                <td className="p-3"><Skeleton className="h-3.5 w-32" /></td>
                <td className="p-3"><Skeleton className="h-3.5 w-56 max-w-full" /></td>
                <td className="p-3"><Skeleton className="h-3.5 w-20" /></td>
                <td className="p-3 text-end"><Skeleton className="h-3.5 w-16" /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
