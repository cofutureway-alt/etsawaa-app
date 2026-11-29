import { data, Form, type LoaderFunctionArgs, useLoaderData } from "react-router";
import { useTranslation } from "react-i18next";
import { createSupabaseServerClient } from "~/lib/supabase/server";
import { requirePanelAccess, requirePermission } from "~/lib/auth/guards";
import { requireLang } from "~/lib/lang.server";
import { PageHeader } from "~/components/layout/PageHeader";
import { RouteErrorBoundary } from "~/components/layout/RouteErrorBoundary";
import { Button, Input } from "~/components/ui";
import { safeLikeTerm } from "~/lib/postgrest";
import { AdminErrorLogsSkeleton } from "~/skeletons/admin/error-logs";
import { logServerError } from "~/lib/error-log.server";

interface ErrorRow { id: string; created_at: string; route: string; method: string; status: number; code: string; message: string; request_id: string }

export async function loader({ request, params }: LoaderFunctionArgs) {
  const lang = requireLang(params);
  const { client } = createSupabaseServerClient(request);
  if (!client) throw data({ reason: "db" }, { status: 503 });
  const viewer = await requirePanelAccess(client, lang, "admin", request);
  requirePermission(viewer, "settings.view");
  const url = new URL(request.url);
  const route = (url.searchParams.get("route") ?? "").slice(0, 200);
  const date = (key: string) => {
    const value = url.searchParams.get(key) ?? "";
    return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value ? value : "";
  };
  const from = date("from"), to = date("to");
  const page = Math.min(1000, Math.max(1, Math.trunc(Number(url.searchParams.get("page"))) || 1));
  let query = client.from("app_error_logs").select("id, created_at, route, method, status, code, message, request_id", { count: "exact" })
    .order("created_at", { ascending: false });
  if (route) query = query.ilike("route", `%${safeLikeTerm(route)}%`);
  if (from) query = query.gte("created_at", `${from}T00:00:00Z`);
  if (to) query = query.lt("created_at", new Date(Date.parse(to) + 86_400_000).toISOString());
  const result = await query.range((page - 1) * 50, page * 50 - 1);
  if (result.error) {
    await logServerError(result.error, { request });
    throw data({ reason: "failed" }, { status: 500 });
  }
  return { rows: (result.data ?? []) as ErrorRow[], route, from, to, page, more: (result.count ?? 0) > page * 50 };
}

export default function ErrorLogs() {
  const d = useLoaderData<typeof loader>();
  const { t, i18n } = useTranslation();
  return <div className="min-w-0 space-y-5">
    <PageHeader title={t("errorLogs.title")} subtitle={t("errorLogs.retention")} />
    <Form method="get" className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Input id="error-route" name="route" label={t("errorLogs.route")} defaultValue={d.route} maxLength={200} />
      <Input id="error-from" name="from" type="date" label={t("errorLogs.from")} defaultValue={d.from} />
      <Input id="error-to" name="to" type="date" label={t("errorLogs.to")} defaultValue={d.to} />
      <Button type="submit">{t("errorLogs.filter")}</Button>
    </Form>
    {d.rows.length ? <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
      {d.rows.map((row) => <li key={row.id} className="min-w-0 space-y-2 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <time dateTime={row.created_at}>{new Date(row.created_at).toLocaleString(i18n.language === "en" ? "en-EG" : "ar-EG-u-nu-latn")}</time>
          <span>{t("errorLogs.status", { status: row.status })}</span>
        </div>
        <p dir="ltr" className="break-all text-start text-sm font-bold">{row.method} {row.route}</p>
        <p className="text-sm text-text-muted">{t(`admin.err_${row.code}`, { defaultValue: t("admin.err_failed") })}</p>
        <details className="text-sm">
          <summary className="cursor-pointer py-2 font-bold text-action">{t("errorLogs.technicalDetails")}</summary>
          <p className="break-all text-text-muted">{t("errorLogs.request", { id: row.request_id })}</p>
        </details>
      </li>)}
    </ul> : <p className="py-6 text-text-muted">{t("errorLogs.empty")}</p>}
    <Form method="get" className="flex gap-3">
      <input type="hidden" name="route" value={d.route} /><input type="hidden" name="from" value={d.from} /><input type="hidden" name="to" value={d.to} />
      <Button type="submit" name="page" value={d.page - 1} disabled={d.page <= 1}>{t("common.prev")}</Button>
      <Button type="submit" name="page" value={d.page + 1} disabled={!d.more}>{t("common.next")}</Button>
    </Form>
  </div>;
}

export function ErrorBoundary() { return <RouteErrorBoundary />; }
export function HydrateFallback() { return <AdminErrorLogsSkeleton />; }
