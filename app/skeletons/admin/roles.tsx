import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader } from "~/skeletons/parts";

/** Admin roles (admin/roles.tsx): PageHeader + add-staff button, the inline
 *  tab bar (min-h-9), the 3 summary tiles, role chips, the permission matrix
 *  card with its sticky save bar, then the staff row list. */
export function AdminRolesSkeleton() {
  return (
    <div aria-busy="true">
      <SkeletonPanelHeader actions={<Skeleton className="h-[38px] w-36 rounded-md" />} />
      <div className="mt-3 inline-flex rounded-lg border border-border bg-surface-alt p-1" aria-hidden="true">
        <Skeleton className="h-9 w-28 rounded-md" />
        <Skeleton className="h-9 w-24 rounded-md" />
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-3" aria-hidden="true">
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="rounded-lg border border-border bg-surface p-4">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="mt-1.5 h-6 w-16" />
          </div>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-surface p-2" aria-hidden="true">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className={`h-9 ${["w-24", "w-28", "w-20", "w-24"][i]} rounded-md`} />
        ))}
      </div>
      <div className="mt-3 rounded-lg border border-border bg-surface-alt/40 p-4" aria-hidden="true">
        <div className="flex flex-col gap-2">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="flex items-center justify-between gap-3 border-b border-border/60 pb-2 last:border-b-0">
              <Skeleton className="h-4 w-44" />
              <Skeleton className="h-4 w-16" />
            </div>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-border bg-surface px-4 py-3">
          <Skeleton className="h-4 w-48" />
          <Skeleton className="ms-auto h-[38px] w-28 rounded-md" />
        </div>
      </div>
      <ul className="mt-4 divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface" aria-hidden="true">
        {Array.from({ length: 4 }, (_, i) => (
          <li key={i} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <Skeleton className="size-9 shrink-0 rounded-full" />
            <Skeleton className="h-4 w-40 max-w-full" />
            <Skeleton className="ms-auto h-9 w-28 rounded-md" />
            <Skeleton className="h-9 w-28 rounded-md" />
          </li>
        ))}
      </ul>
    </div>
  );
}
