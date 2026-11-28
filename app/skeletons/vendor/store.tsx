import { Skeleton } from "~/components/ui/Skeleton";

/** Vendor store settings (vendor/store.tsx): h1, then the settings form's two
 *  Cards (p-5): identity fields (sm:grid-cols-2), category checkbox grid,
 *  logo/banner previews, then contact/social fields and the lg submit. */
export function VendorStoreSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <Skeleton className="h-7 w-40" aria-hidden="true" />
      <form className="flex flex-col gap-4" aria-hidden="true">
        <div className="rounded-lg border border-border bg-surface shadow-1">
          <div className="flex flex-col gap-4 p-5">
            <div className="grid gap-4 sm:grid-cols-2">
              {Array.from({ length: 4 }, (_, i) => (
                <span key={i} className="flex flex-col gap-1.5">
                  <Skeleton className="h-4 w-28" />
                  <Skeleton className="h-[46px] w-full" />
                </span>
              ))}
            </div>
            <div className="grid max-h-56 gap-1 overflow-hidden sm:grid-cols-2">
              {Array.from({ length: 6 }, (_, i) => (
                <span key={i} className="flex items-center gap-2.5">
                  <Skeleton className="size-4" />
                  <Skeleton className="h-4 w-40 max-w-full" />
                </span>
              ))}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <span className="flex items-center gap-3 rounded-md border border-border p-3">
                <Skeleton className="size-16 shrink-0 rounded-full" />
                <span className="flex flex-1 flex-col gap-1.5"><Skeleton className="h-4 w-32" /><Skeleton className="h-[38px] w-28 rounded-md" /></span>
              </span>
              <span className="flex items-center gap-3 rounded-md border border-border p-3">
                <Skeleton className="h-16 w-32 shrink-0 rounded-md" />
                <span className="flex flex-1 flex-col gap-1.5"><Skeleton className="h-4 w-32" /><Skeleton className="h-[38px] w-28 rounded-md" /></span>
              </span>
            </div>
          </div>
        </div>
        <div className="rounded-lg border border-border bg-surface shadow-1">
          <div className="flex flex-col gap-4 p-5">
            <div className="grid gap-4 sm:grid-cols-2">
              {Array.from({ length: 6 }, (_, i) => (
                <span key={i} className="flex flex-col gap-1.5">
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-[46px] w-full" />
                </span>
              ))}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {Array.from({ length: 4 }, (_, i) => (
                <span key={i} className="flex flex-col gap-1.5">
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-[46px] w-full" />
                </span>
              ))}
            </div>
            <Skeleton className="h-[50px] w-40 rounded-md" />
          </div>
        </div>
      </form>
    </div>
  );
}
