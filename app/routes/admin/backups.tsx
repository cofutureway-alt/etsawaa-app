import { useEffect, useState } from "react";
import { data, useFetcher, useLoaderData, useRevalidator, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { useTranslation } from "react-i18next";
import { createSupabaseServerClient } from "~/lib/supabase/server";
import { requirePanelAccess } from "~/lib/auth/guards";
import { requireLang } from "~/lib/lang.server";
import { PageHeader } from "~/components/layout/PageHeader";
import { RouteErrorBoundary } from "~/components/layout/RouteErrorBoundary";
import { Button, Dialog } from "~/components/ui";
import { passwordMatches, presignGet, r2ReadConfig } from "~/lib/backups.server";
import { rateLimit } from "~/lib/rate-limit.server";
import { logServerError } from "~/lib/error-log.server";
import { AdminBackupsSkeleton } from "~/skeletons/admin/backups";

interface Job {
  id: string; status: "queued" | "running" | "done" | "failed"; step: string; progress: number;
  size_bytes: number | null; error: string | null; created_at: string; finished_at: string | null;
  requested_by: string; who: string;
}

/** Admins only — never a permission a staff role can be given. */
async function requireAdmin(request: Request, lang: string) {
  const { client } = createSupabaseServerClient(request);
  if (!client) throw data({ reason: "db" }, { status: 503 });
  const viewer = await requirePanelAccess(client, lang, "admin", request);
  if (viewer.profile.role !== "admin") throw new Response("Forbidden", { status: 403 });
  return { client, viewer };
}

const ipOf = (request: Request) => (request.headers.get("cf-connecting-ip") ?? "").trim() || null;

export async function loader({ request, params }: LoaderFunctionArgs) {
  const lang = requireLang(params);
  const { client } = await requireAdmin(request, lang);
  const { data: rows, error } = await client.from("backup_jobs")
    .select("id, status, step, progress, size_bytes, error, created_at, finished_at, requested_by")
    .order("created_at", { ascending: false }).limit(100);
  if (error) {
    await logServerError(error, { request });
    throw data({ reason: "failed" }, { status: 500 });
  }
  const list = (rows ?? []) as Array<Omit<Job, "who">>;
  const ids = [...new Set(list.map((r) => r.requested_by))];
  const { data: people } = ids.length ? await client.from("profiles").select("id, full_name, email").in("id", ids) : { data: [] };
  const names = new Map(((people ?? []) as Array<{ id: string; full_name: string | null; email: string | null }>).map((p) => [p.id, p.full_name || p.email || ""]));
  const jobs: Job[] = list.map((r) => ({ ...r, who: names.get(r.requested_by) ?? "" }));
  return { jobs, ready: Boolean(r2ReadConfig()) };
}

export async function action({ request, params }: ActionFunctionArgs) {
  const lang = requireLang(params);
  const { client, viewer } = await requireAdmin(request, lang);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const password = String(form.get("password") ?? "");
  // 5 password tries per 15 minutes per admin, start and download together
  if (!rateLimit(`backup-pw:${viewer.user.id}`, 5, 15 * 60_000)) return data({ ok: false, reason: "too_many" }, { status: 429 });
  if (!(await passwordMatches(viewer.user.email, password))) return data({ ok: false, reason: "wrong_password" }, { status: 400 });

  if (intent === "start") {
    const { data: res, error } = await client.rpc("fn_backup_request", { p_ip: ipOf(request) });
    const r = res as { ok: boolean; reason?: string } | null;
    if (error || !r?.ok) return data({ ok: false, reason: r?.reason ?? "failed" }, { status: 400 });
    return { ok: true as const, started: true };
  }
  if (intent === "download") {
    const id = String(form.get("id") ?? "");
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return data({ ok: false, reason: "failed" }, { status: 400 });
    const cfg = r2ReadConfig();
    if (!cfg) return data({ ok: false, reason: "not_ready" }, { status: 503 });
    const { data: res, error } = await client.rpc("fn_backup_download", { p_id: id, p_ip: ipOf(request) });
    const r = res as { ok: boolean; key?: string; reason?: string } | null;
    if (error || !r?.ok || !r.key) return data({ ok: false, reason: r?.reason ?? "failed" }, { status: 400 });
    return { ok: true as const, url: presignGet(cfg, r.key, 300) };
  }
  return data({ ok: false, reason: "failed" }, { status: 400 });
}

function size(bytes: number | null, lang: string) {
  if (!bytes) return "—";
  const gb = bytes / 1073741824;
  const n = gb >= 1 ? gb : bytes / 1048576;
  return `${n.toLocaleString(lang === "en" ? "en" : "ar-EG-u-nu-latn", { maximumFractionDigits: 1 })} ${gb >= 1 ? (lang === "en" ? "GB" : "جيجا") : (lang === "en" ? "MB" : "ميجا")}`;
}

const STEPS = ["start", "databases", "files", "upload", "verify", "done"] as const;

export default function Backups() {
  const { jobs, ready } = useLoaderData<typeof loader>();
  const { t, i18n } = useTranslation();
  const lang = i18n.language === "en" ? "en" : "ar";
  const revalidator = useRevalidator();
  const active = jobs.find((j) => j.status === "queued" || j.status === "running");
  const lastOk = jobs.find((j) => j.status === "done");
  const [ask, setAsk] = useState<null | { intent: "start" } | { intent: "download"; id: string }>(null);
  const fetcher = useFetcher<{ ok: boolean; reason?: string; url?: string; started?: boolean }>();
  const date = (s: string) => new Date(s).toLocaleString(lang === "en" ? "en-EG" : "ar-EG-u-nu-latn", { dateStyle: "medium", timeStyle: "short" });

  // follow a running backup
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => { if (revalidator.state === "idle") revalidator.revalidate(); }, 4000);
    return () => clearInterval(timer);
  }, [active, revalidator]);

  useEffect(() => {
    if (fetcher.state !== "idle" || !fetcher.data?.ok) return;
    setAsk(null);
    if (fetcher.data.url) window.location.assign(fetcher.data.url);
    if (fetcher.data.started) revalidator.revalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetcher.state, fetcher.data]);

  const failed = fetcher.state === "idle" && fetcher.data && !fetcher.data.ok ? fetcher.data.reason ?? "failed" : null;
  const stepIndex = active ? Math.max(0, STEPS.indexOf(active.step as (typeof STEPS)[number])) : 0;
  const parts = ["db", "files", "mail", "server", "apps"] as const;

  return <div className="min-w-0 space-y-5">
    <PageHeader title={t("bk.title")} subtitle={t("bk.subtitle")} />

    <section className="space-y-4 rounded-lg border border-border bg-surface p-4 shadow-1 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-lg font-black">{t("bk.fullTitle")}</h2>
          <p className="text-sm text-text-muted">{lastOk?.finished_at ? t("bk.lastOk", { date: date(lastOk.finished_at) }) : t("bk.none")}</p>
        </div>
        <Button className="min-h-11" disabled={Boolean(active) || !ready} onClick={() => setAsk({ intent: "start" })}>
          {active ? t("bk.running") : t("bk.start")}
        </Button>
      </div>
      {!ready ? <p role="alert" className="text-sm font-bold text-danger">{t("bk.notReady")}</p> : null}
      {active ? <div role="status" className="space-y-2 rounded-lg border border-info/30 bg-info/5 p-4">
        <div className="flex justify-between gap-3 text-sm font-extrabold">
          <span>{active.status === "queued" ? t("bk.queued") : t("bk.step", { step: t(`bk.steps.${STEPS[stepIndex]}`) })}</span>
          <span>{active.progress}%</span>
        </div>
        <div className="h-2.5 overflow-hidden rounded-full bg-border"><div className="h-full rounded-full bg-action transition-[width] duration-500" style={{ width: `${Math.max(3, active.progress)}%` }} /></div>
        <p className="text-xs text-text-muted">{t("bk.background")}</p>
      </div> : null}
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {parts.map((p) => <li key={p} className="text-sm"><b className="block">{t(`bk.part.${p}`)}</b><span className="text-xs text-text-muted">{t(`bk.part.${p}Hint`)}</span></li>)}
      </ul>
    </section>

    <section className="overflow-hidden rounded-lg border border-border bg-surface shadow-1">
      <div className="flex flex-wrap items-center justify-between gap-2 p-4">
        <h2 className="text-base font-black">{t("bk.all")}</h2>
        <span className="text-xs text-text-muted">{t("bk.retention")}</span>
      </div>
      {jobs.length ? <ul className="divide-y divide-border border-t border-border">
        {jobs.map((j) => <li key={j.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4 text-sm">
          <time className="min-w-40 font-bold" dateTime={j.created_at}>{date(j.created_at)}</time>
          <span className="min-w-32 flex-1">{j.who}</span>
          <span className="min-w-16">{size(j.size_bytes, lang)}</span>
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-extrabold ${j.status === "done" ? "bg-success/10 text-success" : j.status === "failed" ? "bg-danger/10 text-danger" : "bg-info/10 text-info"}`}>{t(`bk.status.${j.status}`)}</span>
          <span className="min-w-28">
            {j.status === "done" && j.finished_at && Date.now() - Date.parse(j.finished_at) < 89 * 86_400_000
              ? <Button variant="outline" size="md" className="min-h-11" onClick={() => setAsk({ intent: "download", id: j.id })}>{t("bk.download")}</Button>
              : j.status === "failed" ? <span className="text-xs text-text-muted">{t("bk.failedHint")}</span> : null}
          </span>
        </li>)}
      </ul> : <p className="border-t border-border p-4 text-sm text-text-muted">{t("bk.empty")}</p>}
    </section>

    <section className="space-y-3 rounded-lg border border-border bg-surface p-4 shadow-1 sm:p-6">
      <h2 className="text-base font-black">{t("bk.securityTitle")}</h2>
      <ul className="grid gap-3 text-sm sm:grid-cols-2">
        {(["admins", "password", "encrypted", "links"] as const).map((k) => <li key={k}><b className="block">{t(`bk.sec.${k}`)}</b><span className="text-xs text-text-muted">{t(`bk.sec.${k}Hint`)}</span></li>)}
      </ul>
    </section>

    <Dialog open={Boolean(ask)} onClose={() => setAsk(null)} title={ask?.intent === "download" ? t("bk.dlTitle") : t("bk.startTitle")}>
      <fetcher.Form method="post" className="flex flex-col gap-3">
        <input type="hidden" name="intent" value={ask?.intent ?? ""} />
        {ask?.intent === "download" ? <input type="hidden" name="id" value={ask.id} /> : null}
        <p className="text-sm text-text-muted">{ask?.intent === "download" ? t("bk.dlText") : t("bk.startText")}</p>
        <label className="grid gap-1 text-sm font-bold">{t("bk.password")}
          <input type="password" name="password" required autoComplete="current-password" maxLength={200}
            className="min-h-11 rounded-lg border border-border-strong bg-surface px-3 text-base" />
        </label>
        {failed ? <p role="alert" className="text-sm font-bold text-danger">{t(`bk.error.${failed}`, { defaultValue: t("bk.error.failed") })}</p> : null}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" className="min-h-11" onClick={() => setAsk(null)}>{t("common.cancel")}</Button>
          <Button type="submit" className="min-h-11" disabled={fetcher.state !== "idle"}>{ask?.intent === "download" ? t("bk.download") : t("bk.confirm")}</Button>
        </div>
      </fetcher.Form>
    </Dialog>
  </div>;
}

export function HydrateFallback() { return <AdminBackupsSkeleton />; }
export { RouteErrorBoundary as ErrorBoundary };
