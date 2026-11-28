import { Skeleton } from "~/components/ui/Skeleton";

/** order-track.tsx — the narrow max-w-3xl tracker: back link, title, timeline
 *  sections with dot rows (size-4 dots + status pills). */
export function OrderTrackSkeleton() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6" aria-busy="true">
      <Skeleton className="h-4 w-24" aria-hidden="true" />
      <Skeleton className="mt-1 h-7 w-52" aria-hidden="true" />
      <div className="mt-5 flex flex-col gap-5">
        {Array.from({ length: 2 }, (_, g) => (
          <section key={g} aria-hidden="true" className="rounded-md border border-border bg-surface p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-6 w-24 rounded-md" />
            </div>
            <ol className="mt-4 flex flex-col">
              {Array.from({ length: 4 }, (_, i) => (
                <li key={i} className="relative flex gap-3 pb-4 last:pb-0">
                  <Skeleton className="relative z-10 mt-1 size-4 shrink-0 rounded-full border-2 border-surface" />
                  <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <Skeleton className="h-4 w-48 max-w-full" />
                    <Skeleton className="h-3.5 w-28" />
                  </span>
                </li>
              ))}
            </ol>
          </section>
        ))}
      </div>
    </div>
  );
}
