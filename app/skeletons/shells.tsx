import type { ReactNode } from "react";
import { Skeleton } from "~/components/ui/Skeleton";

/**
 * Layout shells drawn around a page skeleton when the navigation starts from
 * OUTSIDE that layout (e.g. product page -> login): the outer layout's
 * RoutePending owns the pending state then, and without these the skeleton
 * would lose the centered auth column or the account sidebar.
 */

/** layouts/auth.tsx: centered column, h-14 logo (279x224 -> 70px wide), the
 *  login subtitle, then the card, then the "home" link row. */
export function AuthShellSkeleton({ children, login }: { children: ReactNode; login: boolean }) {
  return (
    <div className="flex w-full flex-col items-center py-4" aria-busy="true">
      <div className="mb-6 flex flex-col items-center gap-2" aria-hidden="true">
        <Skeleton className="h-14 w-[70px]" />
        {login ? <span className="flex h-5 items-center"><Skeleton className="h-3.5 w-48" /></span> : null}
      </div>
      {children}
      <span className="mt-5 flex h-4 items-center" aria-hidden="true"><Skeleton className="h-3 w-24" /></span>
    </div>
  );
}

/** layouts/account.tsx: crumbs, IdentityCard (3/1 banner + p-5 identity row),
 *  the w-60 desktop sidebar (11 links) or the min-h-12 mobile dropdown. */
export function AccountShellSkeleton({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-page px-4 py-6" aria-busy="true">
      <span className="mb-4 flex h-4 items-center" aria-hidden="true"><Skeleton className="h-3 w-32" /></span>
      <section aria-hidden="true" className="mb-5 overflow-hidden rounded-lg border border-border bg-surface shadow-1">
        <Skeleton className="aspect-[3/1] w-full rounded-none" />
        <div className="flex flex-col items-center gap-3 p-5 sm:flex-row sm:gap-4">
          <Skeleton className="size-16 shrink-0 rounded-full" />
          <div className="flex min-w-0 flex-1 flex-col items-center gap-2 sm:items-start">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-6 w-32 rounded-full" />
          </div>
          <Skeleton className="h-11 w-36" />
        </div>
      </section>
      <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:gap-6">
        <aside aria-hidden="true" className="hidden w-60 shrink-0 lg:block">
          <div className="flex flex-col gap-1 rounded-lg border border-border bg-surface p-2">
            {Array.from({ length: 11 }, (_, i) => (
              <span key={i} className="flex h-10 items-center gap-3 px-3">
                <Skeleton className="size-[17px] shrink-0" />
                <Skeleton className={`h-3.5 ${["w-24", "w-20", "w-28", "w-16", "w-24", "w-20", "w-28", "w-24", "w-20", "w-28", "w-24"][i]}`} />
              </span>
            ))}
          </div>
          <span className="mt-3 flex h-4 items-center px-2"><Skeleton className="h-2.5 w-28" /></span>
        </aside>
        <div className="min-w-0 flex-1">
          <Skeleton className="mb-4 h-12 w-full rounded-lg lg:hidden" aria-hidden="true" />
          {children}
        </div>
      </div>
    </div>
  );
}
