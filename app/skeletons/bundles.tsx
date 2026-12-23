import { Skeleton } from "~/components/ui/Skeleton";

/** Bundle listing: title row, filters panel beside a grid of bundle cards. */
export function BundlesSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <Skeleton className="h-4 w-32" />
      <div className="flex flex-wrap items-end justify-between gap-3"><span><Skeleton className="h-8 w-36" /><Skeleton className="mt-2 h-4 w-64" /></span><Skeleton className="h-11 w-full rounded-md sm:w-48" /></div>
      <div className="grid items-start gap-4 lg:grid-cols-[230px_minmax(0,1fr)]">
        <Skeleton className="hidden h-[420px] rounded-lg lg:block" />
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(270px,100%),1fr))] gap-4">
          {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-[430px] rounded-lg" />)}
        </div>
      </div>
    </div>
  );
}

/** One bundle: dark hero, then the pieces beside the summary. */
export function BundleSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <Skeleton className="h-4 w-48" />
      <Skeleton className="-mx-4 h-[420px] sm:mx-0 sm:rounded-2xl lg:h-[340px]" />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_350px]">
        <div className="flex flex-col gap-3.5">{Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-52 rounded-lg" />)}</div>
        <Skeleton className="hidden h-[400px] rounded-lg lg:block" />
      </div>
    </div>
  );
}

/** Bundle tables in the merchant and admin panels. */
export function PanelBundlesSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <div className="flex items-center justify-between gap-3"><span><Skeleton className="h-8 w-32" /><Skeleton className="mt-2 h-4 w-60" /></span><Skeleton className="h-11 w-32 rounded-md" /></div>
      <Skeleton className="h-11 w-full max-w-xl" />
      <Skeleton className="h-[106px] rounded-lg" />
      <div className="flex flex-col gap-px overflow-hidden rounded-lg border border-border">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-[84px]" />)}</div>
    </div>
  );
}

/** Bundle editor and admin review: wide column beside a narrow one. */
export function PanelBundleSkeleton() {
  return (
    <div className="flex flex-col gap-[18px]" aria-busy="true">
      <Skeleton className="h-8 w-48" />
      <div className="grid items-start gap-[18px] lg:grid-cols-[minmax(0,1fr)_330px]">
        <div className="flex flex-col gap-[18px]"><Skeleton className="h-[420px] rounded-lg" /><Skeleton className="h-[260px] rounded-lg" /></div>
        <div className="flex flex-col gap-[18px]"><Skeleton className="h-[300px] rounded-lg" /><Skeleton className="h-[320px] rounded-lg" /></div>
      </div>
    </div>
  );
}
