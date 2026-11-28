import { Skeleton } from "~/components/ui/Skeleton";

/** Admin vendor edit (admin/vendors_.$id.edit.tsx, id admin-vendor-edit):
 *  bare root — back link, h1 + meta, the underlined tab row, then the three
 *  panel cards (form fields, the 2/3-col read-out dl, wallet tiles, divided
 *  lists). */
export function AdminVendorEditSkeleton() {
  return (
    <div aria-busy="true">
      <Skeleton className="h-4 w-24" aria-hidden="true" />
      <Skeleton className="mt-1 h-7 w-56" aria-hidden="true" />
      <div className="mt-1 flex flex-wrap items-center gap-2" aria-hidden="true">
        <Skeleton className="h-3.5 w-28" />
        <Skeleton className="h-3.5 w-20" />
        <Skeleton className="h-5 w-16 rounded-full" />
      </div>
      <div className="mt-4 flex gap-1 border-b border-border" aria-hidden="true">
        {["w-28", "w-32", "w-24"].map((w, i) => (
          <Skeleton key={i} className={`h-10 ${w} rounded-t-md`} />
        ))}
      </div>
      <div className="mt-3 rounded-lg border border-border bg-surface shadow-1" aria-hidden="true">
        <div className="border-b border-border px-4 py-3"><Skeleton className="h-4 w-36" /></div>
        <div className="flex flex-col gap-3 p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            {Array.from({ length: 4 }, (_, i) => (
              <span key={i} className="flex flex-col gap-1.5">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-[46px] w-full" />
              </span>
            ))}
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-1 md:grid-cols-3">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="flex justify-between gap-3">
                <Skeleton className="h-3.5 w-24" />
                <Skeleton className="h-3.5 w-28" />
              </div>
            ))}
          </dl>
          <div className="flex flex-wrap items-end gap-2 border-t border-border pt-3">
            <Skeleton className="h-[46px] w-28" />
            <Skeleton className="h-[46px] w-52" />
            <Skeleton className="h-[38px] w-32 rounded-md" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            {Array.from({ length: 2 }, (_, i) => (
              <Skeleton key={i} className="h-20 rounded-md" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
