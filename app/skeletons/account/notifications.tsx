import { Skeleton } from "~/components/ui/Skeleton";

/** Account notifications (account/notifications.tsx): filter chips + mark-all,
 *  then a stack of notification rows (head line + body line + actions). */
export function AccountNotificationsSkeleton() {
  return (
    <div aria-busy="true">
      <div className="flex flex-wrap items-center justify-between gap-2" aria-hidden="true">
        <div className="flex flex-wrap gap-2">
          <Skeleton className="h-8 w-28" />
          <Skeleton className="h-8 w-24" />
        </div>
        <Skeleton className="h-[30px] w-28" />
      </div>
      <ul className="mt-3 flex flex-col gap-2" aria-hidden="true">
        {Array.from({ length: 8 }, (_, i) => (
          <li key={i} className="rounded-md border border-border bg-surface p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Skeleton className="h-5 w-48" />
              <Skeleton className="h-4 w-24" />
            </div>
            <Skeleton className="mt-1.5 h-4 w-full" />
            <Skeleton className="mt-1 h-4 w-2/3" />
          </li>
        ))}
      </ul>
    </div>
  );
}
