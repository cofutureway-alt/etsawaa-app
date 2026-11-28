import { Skeleton } from "~/components/ui/Skeleton";

/** compare.tsx — title, then the two-product table on md+ (w-48 label column,
 *  min-w-56 product columns with size-14 images) / stacked cards on phones. */
export function CompareSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <Skeleton className="h-4 w-40" aria-hidden="true" />
      <Skeleton className="h-7 w-44" aria-hidden="true" />
      <div aria-hidden="true" className="hidden overflow-x-auto rounded-lg border border-border bg-surface md:block">
        <table className="w-full min-w-[600px] text-sm">
          <thead className="border-b border-border bg-surface-alt">
            <tr>
              <th className="w-48 p-3" />
              {Array.from({ length: 2 }, (_, i) => (
                <th key={i} className="min-w-56 p-3">
                  <span className="flex items-center gap-3">
                    <Skeleton className="size-14 rounded-md" />
                    <span className="flex flex-1 flex-col gap-1.5">
                      <Skeleton className="h-4 w-3/4" />
                      <Skeleton className="h-4 w-16" />
                    </span>
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {Array.from({ length: 6 }, (_, r) => (
              <tr key={r}>
                <td className="p-3"><Skeleton className="h-4 w-32" /></td>
                {Array.from({ length: 2 }, (_, c) => (
                  <td key={c} className="min-w-56 p-3"><Skeleton className="h-4 w-3/4 max-w-full" /></td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-col gap-4 md:hidden" aria-hidden="true">
        {Array.from({ length: 2 }, (_, i) => (
          <section key={i} className="rounded-lg border border-border bg-surface p-4">
            <span className="flex items-center gap-3">
              <Skeleton className="size-16 rounded-md" />
              <span className="flex flex-1 flex-col gap-1.5">
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-4 w-16" />
              </span>
            </span>
            <div className="mt-3 flex flex-col gap-2 border-t border-border pt-3">
              {Array.from({ length: 3 }, (_, j) => (
                <div key={j} className="flex justify-between gap-3">
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-4 w-2/3" />
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
