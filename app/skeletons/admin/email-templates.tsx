import { Skeleton } from "~/components/ui/Skeleton";

/** Admin email studio (admin/email-templates.tsx → EmailStudio): the 240px
 *  template sidebar beside the editor (title, ar/en tabs, labeled fields) and
 *  the preview pane. */
export function AdminEmailTemplatesSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <header className="flex flex-wrap items-start justify-between gap-4" aria-hidden="true">
        <span className="flex flex-col gap-2">
          <Skeleton className="h-8 w-56" />
          <Skeleton className="h-4 w-full max-w-2xl" />
        </span>
        <Skeleton className="h-6 w-20 rounded-full" />
      </header>
      <div className="grid items-start gap-5 lg:grid-cols-[240px_minmax(0,1fr)]">
        <aside aria-hidden="true" className="overflow-hidden rounded-xl border border-border bg-surface">
          <div className="flex flex-col gap-3 border-b border-border p-3">
            <Skeleton className="h-[46px] w-full" />
            <Skeleton className="h-[46px] w-full" />
          </div>
          <div>
            {Array.from({ length: 7 }, (_, i) => (
              <div key={i} className="flex flex-col gap-2 border-b border-border px-4 py-4">
                <Skeleton className="h-4 w-40 max-w-full" />
                <Skeleton className="h-3 w-32" />
              </div>
            ))}
          </div>
        </aside>
        <section className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <span className="flex flex-col gap-1.5">
              <Skeleton className="h-6 w-48" />
              <Skeleton className="h-3.5 w-32" />
            </span>
            <Skeleton className="h-[30px] w-24" />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
            <span className="flex gap-2">
              <Skeleton className="h-11 w-16 rounded-lg" />
              <Skeleton className="h-11 w-16 rounded-lg" />
            </span>
            <span className="flex gap-2">
              <Skeleton className="h-[30px] w-20" />
              <Skeleton className="h-[30px] w-20" />
            </span>
          </div>
          <div className="grid min-w-0 items-start gap-6 min-[1600px]:grid-cols-[minmax(300px,1fr)_minmax(360px,1.1fr)]">
            <span className="flex min-w-0 flex-col gap-5">
              {Array.from({ length: 3 }, (_, i) => (
                <span key={i} className="flex flex-col gap-2">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className={i === 2 ? "h-40 w-full" : "h-[46px] w-full"} />
                </span>
              ))}
            </span>
            <section aria-hidden="true" className="overflow-hidden rounded-xl border border-border bg-surface-alt">
              <div className="flex items-center justify-between border-b border-border bg-surface px-4 py-3">
                <Skeleton className="h-4 w-20" />
                <span className="flex gap-1">
                  <Skeleton className="h-9 w-16 rounded-md" />
                  <Skeleton className="h-9 w-20 rounded-md" />
                </span>
              </div>
              <Skeleton className="mx-auto m-2 h-[420px] w-full max-w-[640px] rounded-md" />
            </section>
          </div>
        </section>
      </div>
    </div>
  );
}
