import { data, Form, redirect, useActionData, useNavigation } from "react-router";
import type { Route } from "./+types/staff-link";
import { useTranslation } from "react-i18next";
import { createSupabaseServerClient } from "~/lib/supabase/server";
import { getSupabaseAdminClient } from "~/lib/supabase/admin";
import { getViewer } from "~/lib/auth/guards";
import { requireLang } from "~/lib/lang.server";
import { sameOriginRequest } from "~/lib/locale-preference.server";
import { rateLimit } from "~/lib/rate-limit.server";
import { LINK_CODE, redeemPortalLink } from "~/lib/portal-link.server";
import { Button } from "~/components/ui";
import { RouteErrorBoundary } from "~/components/layout/RouteErrorBoundary";
import { StaffLinkSkeleton } from "~/skeletons/staff-link";

/**
 * /:lang/staff-link?code=… — an employee opened this from the employee portal. They sign in
 * here with their own etsawaa.com account and confirm; the portal then records the link.
 */
export function meta() {
  return [{ title: "ربط حساب الموظف" }, { name: "robots", content: "noindex" }];
}

export const headers: Route.HeadersFunction = () => ({ "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" });

export async function loader({ request, params }: Route.LoaderArgs) {
  const lang = requireLang(params);
  const url = new URL(request.url);
  const code = url.searchParams.get("code") ?? "";
  const { client } = createSupabaseServerClient(request);
  if (!client) throw data({ reason: "db" }, { status: 503 });
  const { viewer } = (await getViewer(client)) ?? { viewer: null };
  if (!viewer) throw redirect(`/${lang}/auth/login?next=${encodeURIComponent(url.pathname + url.search)}`);
  const { data: link } = await client.from("staff_portal_links").select("portal_name").eq("user_id", viewer.user.id).maybeSingle();
  return {
    lang, code: LINK_CODE.test(code) ? code : "", badCode: !LINK_CODE.test(code),
    name: viewer.profile.full_name ?? "", email: viewer.user.email ?? "", linkedAs: (link?.portal_name as string | undefined) ?? null,
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  requireLang(params);
  if (!sameOriginRequest(request)) return data({ ok: false as const, reason: "failed" }, { status: 403 });
  const { client } = createSupabaseServerClient(request);
  const admin = getSupabaseAdminClient();
  if (!client || !admin) return data({ ok: false as const, reason: "failed" }, { status: 503 });
  const { viewer } = (await getViewer(client)) ?? { viewer: null };
  if (!viewer) return data({ ok: false as const, reason: "failed" }, { status: 401 });
  if (!rateLimit(`staff-link:${viewer.user.id}`, 10, 10 * 60_000)) return data({ ok: false as const, reason: "failed" }, { status: 429 });
  const form = await request.formData();
  const result = await redeemPortalLink(admin, String(form.get("code") ?? ""), {
    id: viewer.user.id, name: viewer.profile.full_name ?? viewer.user.email ?? "",
  });
  return result.ok ? { ok: true as const, employeeName: result.employeeName } : data({ ok: false as const, reason: result.reason }, { status: 400 });
}

export default function StaffLink({ loaderData }: Route.ComponentProps) {
  const { t } = useTranslation();
  const result = useActionData<typeof action>();
  const busy = useNavigation().state !== "idle";
  const done = result && "ok" in result && result.ok;
  return (
    <main className="mx-auto flex w-full max-w-lg flex-col gap-4 px-4 py-10">
      <section className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-6">
        <h1 className="text-2xl font-extrabold text-text">{t("staffLink.title")}</h1>
        {done ? (
          <>
            <p className="rounded-md bg-success-soft p-3 font-bold text-success">{t("staffLink.done", { name: result.employeeName })}</p>
            <p className="text-text-muted">{t("staffLink.goBack")}</p>
          </>
        ) : loaderData.badCode ? (
          <p className="rounded-md bg-danger-soft p-3 font-bold text-danger">{t("staffLink.badCode")}</p>
        ) : (
          <>
            <p className="text-text">{t("staffLink.intro")}</p>
            <div className="rounded-md border border-border p-3 text-sm">
              <div className="text-text-muted">{t("staffLink.thisAccount")}</div>
              <div className="font-bold text-text">{loaderData.name || "—"}</div>
              <div className="text-text-muted" dir="ltr">{loaderData.email}</div>
            </div>
            {loaderData.linkedAs ? <p className="text-sm text-text-muted">{t("staffLink.alreadyLinked", { name: loaderData.linkedAs })}</p> : null}
            <p className="text-sm text-text-muted">{t("staffLink.notYou")}</p>
            {result && "reason" in result ? <p role="alert" className="rounded-md bg-danger-soft p-3 font-bold text-danger">{t(`staffLink.errors.${result.reason}`)}</p> : null}
            <Form method="post">
              <input type="hidden" name="code" value={loaderData.code} />
              <Button type="submit" disabled={busy}>{t("staffLink.confirm")}</Button>
            </Form>
          </>
        )}
      </section>
    </main>
  );
}

export function ErrorBoundary() {
  return <RouteErrorBoundary />;
}
export function HydrateFallback() {
  return <StaffLinkSkeleton />;
}
