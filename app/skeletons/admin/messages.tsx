import { Skeleton } from "~/components/ui/Skeleton";

/** Admin messages (admin/messages.tsx → MessagesPage): the tab card
 *  (px-3.5 py-3 tabs with underline) and notification rows (disc + name +
 *  channel chips) grouped under uppercase group labels. */
export function AdminMessagesSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <Skeleton className="h-11 w-full rounded-lg sm:h-12" aria-hidden="true" />
      <div className="rounded-lg border border-border bg-surface shadow-1" aria-hidden="true">
        <div className="flex gap-1 overflow-hidden border-b border-border px-2">
          {["w-24", "w-20", "w-28", "w-24"].map((w, i) => (
            <Skeleton key={i} className={`h-[42px] ${w} rounded-b-none`} />
          ))}
        </div>
        <div className="flex flex-col gap-5 p-3 sm:p-5">
          {Array.from({ length: 2 }, (_, g) => (
            <section key={g} className="flex flex-col gap-2">
              <Skeleton className="h-3.5 w-24" />
              <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border">
                {Array.from({ length: 3 }, (_, i) => (
                  <li key={i} className="flex flex-col gap-3 bg-surface p-3 sm:p-4 lg:flex-row lg:items-center lg:justify-between">
                    <span className="flex min-w-0 items-start gap-3">
                      <Skeleton className="size-9 shrink-0 rounded-full" />
                      <span className="flex min-w-0 flex-col gap-1.5">
                        <Skeleton className="h-4 w-44 max-w-full" />
                        <Skeleton className="h-3.5 w-32" />
                      </span>
                    </span>
                    <span className="flex flex-wrap items-center gap-2">
                      <Skeleton className="h-8 w-24 rounded-full" />
                      <Skeleton className="h-8 w-24 rounded-full" />
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
