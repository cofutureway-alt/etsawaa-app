import { Skeleton } from "~/components/ui/Skeleton";

/**
 * sell.tsx — full-bleed page that breaks out of the layout container with its
 * own inner max-w-page px-4 wrappers: the tinted hero band (two columns on lg,
 * 48px CTAs, 2-col facts grid), then the body sections (why cards 1/2/4,
 * steps 5-across, posts 1/2/3, the site-map card 1/2/3).
 */
export function SellSkeleton() {
  return (
    <div className="flex w-full flex-col" aria-busy="true">
      <section className="border-b border-border bg-surface-tint" aria-hidden="true">
        <div className="mx-auto grid w-full max-w-page items-center gap-8 px-4 py-10 sm:py-14 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-12">
          <span className="flex flex-col gap-3">
            <Skeleton className="h-6 w-32 rounded-full" />
            <Skeleton className="h-9 w-full max-w-xl sm:h-11" />
            <Skeleton className="h-9 w-5/6 max-w-xl" />
            <Skeleton className="h-4 w-full max-w-lg" />
            <Skeleton className="mt-1 h-4 w-2/3 max-w-lg" />
            <span className="mt-2 flex gap-3">
              <Skeleton className="h-12 w-40 rounded-md" />
              <Skeleton className="h-12 w-32 rounded-md" />
            </span>
          </span>
          <div className="grid grid-cols-2 gap-3">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="rounded-lg border border-border bg-surface p-4">
                <Skeleton className="h-7 w-16" />
                <Skeleton className="mt-1.5 h-4 w-24 max-w-full" />
              </div>
            ))}
          </div>
        </div>
      </section>
      <div className="mx-auto flex w-full max-w-page flex-col gap-14 px-4 py-12 sm:gap-16 sm:py-16">
        <section aria-hidden="true">
          <Skeleton className="h-8 w-56" />
          <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="rounded-lg border border-border bg-surface p-4">
                <Skeleton className="size-9 rounded-md" />
                <Skeleton className="mt-2 h-5 w-32" />
                <Skeleton className="mt-1.5 h-4 w-full" />
                <Skeleton className="mt-1 h-4 w-2/3" />
              </div>
            ))}
          </div>
        </section>
        <section aria-hidden="true">
          <Skeleton className="h-8 w-48" />
          <ol className="mt-6 grid gap-3 md:grid-cols-5">
            {Array.from({ length: 5 }, (_, i) => (
              <li key={i} className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-4">
                <Skeleton className="size-9 rounded-full" />
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-3.5 w-full" />
              </li>
            ))}
          </ol>
        </section>
        <section aria-hidden="true">
          <Skeleton className="h-8 w-52" />
          <ul className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 3 }, (_, i) => (
              <li key={i} className="overflow-hidden rounded-lg border border-border bg-surface">
                <Skeleton className="aspect-[600/315] w-full rounded-none" />
                <div className="flex flex-col gap-2 p-4">
                  <Skeleton className="h-5 w-3/4" />
                  <Skeleton className="h-4 w-full" />
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
