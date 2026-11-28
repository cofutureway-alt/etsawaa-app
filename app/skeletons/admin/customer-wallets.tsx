import { Skeleton } from "~/components/ui/Skeleton";

/** Admin customer wallets (admin/customer-wallets.tsx): custom header, 3 KPI
 *  tiles (sm:grid-cols-3, first tinted-top), the GET search field, then the
 *  5-column table (th p-3) on md+ / rows on phones. */
export function AdminCustomerWalletsSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <div aria-hidden="true">
        <Skeleton className="h-7 w-56" />
        <Skeleton className="mt-1 h-3.5 w-72 max-w-full" />
      </div>
      <dl className="grid gap-3 sm:grid-cols-3" aria-hidden="true">
        {Array.from({ length: 3 }, (_, i) => (
          <div
            key={i}
            className={`rounded-lg border bg-surface p-4 shadow-1 ${i === 0 ? "border-t-[3px] border-t-action border-border" : "border-border"}`}
          >
            <Skeleton className="h-3.5 w-28" />
            <Skeleton className="mt-1.5 h-7 w-20" />
          </div>
        ))}
      </dl>
      <Skeleton className="h-[38px] w-full max-w-sm rounded-md" aria-hidden="true" />
      <div className="hidden overflow-x-auto rounded-lg border border-border bg-surface shadow-1 md:block" aria-hidden="true">
        <table className="w-full text-sm">
          <thead className="border-b border-border bg-surface-tint/50">
            <tr>
              {["w-40", "w-32", "w-24", "w-24", "w-20"].map((w, i) => (
                <th key={i} className={`p-3 ${i === 4 ? "text-end" : "text-start"}`}><Skeleton className={`h-3 ${w}`} /></th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {Array.from({ length: 10 }, (_, r) => (
              <tr key={r}>
                <td className="p-3">
                  <span className="flex items-center gap-2.5">
                    <Skeleton className="size-9 shrink-0 rounded-full" />
                    <span className="flex flex-col gap-1"><Skeleton className="h-3.5 w-32" /><Skeleton className="h-3 w-24" /></span>
                  </span>
                </td>
                {["w-24", "w-16", "w-16", "w-16"].map((w, j) => (
                  <td key={j} className="p-3"><Skeleton className={`h-3.5 ${w}`} /></td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="flex flex-col gap-3 md:hidden" aria-hidden="true">
        {Array.from({ length: 3 }, (_, i) => (
          <li key={i} className="rounded-md border border-border bg-surface p-3">
            <div className="flex items-center gap-2.5">
              <Skeleton className="size-9 shrink-0 rounded-full" />
              <Skeleton className="h-3.5 w-40 max-w-full" />
            </div>
            <Skeleton className="mt-2 h-3.5 w-24" />
          </li>
        ))}
      </ul>
    </div>
  );
}
