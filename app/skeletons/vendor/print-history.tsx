import { Skeleton } from "~/components/ui/Skeleton";
import { SkeletonPanelHeader } from "~/skeletons/parts";

/** Vendor print history (vendor/print-history.tsx): PageHeader + the plain
 *  5-column table (th/td p-2.5, no min-width, no card chrome). */
export function VendorPrintHistorySkeleton() {
  return (
    <div aria-busy="true">
      <SkeletonPanelHeader count={false} />
      <div className="mt-4 overflow-x-auto rounded-md border border-border" aria-hidden="true">
        <table className="w-full text-sm">
          <thead className="bg-surface-tint text-xs">
            <tr>
              {["w-28", "w-32", "w-16", "w-36", "w-20"].map((w, i) => (
                <th key={i} className="p-2.5 text-start"><Skeleton className={`h-3 ${w}`} /></th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: 10 }, (_, r) => (
              <tr key={r} className="border-t border-border">
                {["w-32", "w-36", "w-12", "w-40", "w-24"].map((w, j) => (
                  <td key={j} className="p-2.5"><Skeleton className={`h-3.5 ${w}`} /></td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
