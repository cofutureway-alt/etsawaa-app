import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader } from "~/skeletons/parts";

/** Admin brand editor (admin/catalog/brand-edit.tsx): breadcrumbs, PageHeader
 *  with the view link, then the lg:[1fr_320px] form — identity/about sections
 *  (sm:grid-cols-2 fields, textareas) beside the sticky aside (3/2 logo
 *  plate, visibility, submit). */
export function AdminCatalogBrandEditSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <Skeleton className="h-3.5 w-40" aria-hidden="true" />
      <SkeletonPanelHeader count={false} actions={<Skeleton className="h-[38px] w-36 rounded-md" />} />
      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <div className="flex flex-col gap-4" aria-hidden="true">
          {[4, 3].map((fields, s) => (
            <section key={s} className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 shadow-1 sm:p-5">
              <Skeleton className="h-5 w-36" />
              <div className="grid gap-3 sm:grid-cols-2">
                {Array.from({ length: fields }, (_, i) => (
                  <span key={i} className="flex flex-col gap-1.5">
                    <Skeleton className="h-4 w-28" />
                    <Skeleton className={s === 0 ? "h-[46px] w-full" : "h-24 w-full rounded-md"} />
                  </span>
                ))}
              </div>
              {s === 1 ? (
                <div className="flex flex-wrap gap-2">
                  {Array.from({ length: 4 }, (_, i) => (
                    <Skeleton key={i} className="h-8 w-28 rounded-full" />
                  ))}
                </div>
              ) : null}
            </section>
          ))}
        </div>
        <aside className="flex flex-col gap-4 lg:sticky lg:top-20 lg:self-start" aria-hidden="true">
          <div className="rounded-lg border border-border bg-surface shadow-1">
            <div className="border-b border-border px-4 py-3"><Skeleton className="h-4 w-28" /></div>
            <div className="p-4">
              <Skeleton className="aspect-[3/2] w-full rounded-lg" />
              <div className="mt-3 flex gap-2">
                <Skeleton className="h-[38px] flex-1 rounded-md" />
                <Skeleton className="h-[38px] flex-1 rounded-md" />
              </div>
            </div>
          </div>
          <div className="rounded-lg border border-border bg-surface shadow-1">
            <div className="p-4">
              <span className="flex items-center gap-2.5"><Skeleton className="size-4" /><Skeleton className="h-4 w-32" /></span>
              <span className="mt-3 flex flex-col gap-1.5"><Skeleton className="h-4 w-24" /><Skeleton className="h-[46px] w-full" /></span>
              <Skeleton className="mt-4 h-[38px] w-full rounded-md" />
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
