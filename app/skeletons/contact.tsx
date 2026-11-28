import { Skeleton } from "~/components/ui/Skeleton";

/**
 * contact.tsx — flex flex-col gap-6: the hero banner (rounded-2xl, py-8/10),
 * the max-w-3xl form card (audience toggle min-h-12, topic chips, 46px fields
 * in 2 cols, textarea, dashed dropzone, min-h-12 submit), the channels grid.
 */
export function ContactSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <Skeleton className="h-5 w-40" aria-hidden="true" />
      {/* same box as the red hero: badge, h1 (40px at sm), subtitle, response-time line */}
      <div aria-hidden="true" className="overflow-hidden rounded-2xl bg-surface-tint px-5 py-8 sm:px-10 sm:py-10">
        <Skeleton className="h-6 w-32 rounded-full" />
        <Skeleton className="mt-3 h-8 w-64 max-w-full sm:h-10" />
        <span className="mt-2 flex h-5 items-center sm:h-[26px]"><Skeleton className="h-4 w-full max-w-xl" /></span>
        <Skeleton className="mt-4 h-4 w-48" />
      </div>
      <section
        aria-hidden="true"
        className="mx-auto flex w-full max-w-3xl flex-col gap-4 rounded-2xl border border-border bg-surface p-5 shadow-1 sm:p-7"
      >
        <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-border bg-surface-tint p-1.5">
          <Skeleton className="h-12 rounded-lg" />
          <Skeleton className="h-12 rounded-lg" />
        </div>
        <div className="flex flex-wrap gap-2">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-9 w-28 rounded-full" />
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {Array.from({ length: 4 }, (_, i) => (
            <span key={i} className="flex flex-col gap-1.5">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-[46px] w-full" />
            </span>
          ))}
        </div>
        <span className="flex flex-col gap-1.5">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-36 w-full" />
        </span>
        <div className="flex flex-col items-center gap-2 rounded-xl border-2 border-dashed border-border px-4 py-5">
          <Skeleton className="h-8 w-8 rounded-full" />
          <Skeleton className="h-4 w-48" />
        </div>
        <Skeleton className="h-12 w-full rounded-md" />
      </section>
      <section aria-hidden="true" className="mx-auto w-full max-w-3xl">
        <ul className="grid gap-2.5 sm:grid-cols-2">
          {Array.from({ length: 2 }, (_, i) => (
            <li key={i} className="flex items-center gap-3 rounded-xl border border-border bg-surface px-4 py-3 shadow-1">
              <Skeleton className="size-10 shrink-0 rounded-full" />
              <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-3.5 w-40 max-w-full" />
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
