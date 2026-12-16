import { databaseError } from "~/lib/error-log.server";
import type { Route } from "./+types/verification";
import { Link, data, useFetcher, useRevalidator, redirect } from "react-router";
import { clientSwitch } from "~/lib/supabase/request-scope";
import { useTranslation } from "react-i18next";
import { requireLang } from "~/lib/lang.server";
import { createSupabaseServerClient } from "~/lib/supabase/server";
import { requirePanelAccess } from "~/lib/auth/guards";
import { fetchVendorConfig, fetchVendorDocuments, fetchVendorRow } from "~/features/vendor/api";
import { DocumentRows, documentRowStates } from "~/features/vendor/components/DocumentsPanel";
import { graceDaysLeft, isGraceActive } from "~/features/vendor/config";
import { idSides } from "~/features/vendor/id-sides";
import { Button } from "~/components/ui";
import { AlertIcon, CheckIcon, ShieldIcon } from "~/components/ui/icons";
import { RouteErrorBoundary } from "~/components/layout/RouteErrorBoundary";
import { useActionToast } from "~/components/layout/ActionFeedback";
import { VendorVerificationSkeleton } from "~/skeletons/vendor/verification";

/**
 * Seller → Verification: the store's verification state, the admin's notes,
 * every document image with its review result, replacement of rejected
 * images, re-submission for review and the history of status changes. Also
 * the place a suspended seller reads why (read-only).
 */

export async function loader({ request, params }: Route.LoaderArgs) {
  const lang = requireLang(params);
  const { client } = createSupabaseServerClient(request);
  if (!client) throw data({ reason: "db" }, { status: 503 });
  const viewer = await requirePanelAccess(client, lang, "vendor", request);
  const vendor = await fetchVendorRow(client, viewer.user.id);
  if (!vendor) throw Response.redirect(new URL(`/${lang}/vendor/onboarding`, request.url).toString(), 302);
  const [documents, config, extra, history] = await Promise.all([
    fetchVendorDocuments(client, vendor.id),
    fetchVendorConfig(client),
    client.from("vendors").select("verification_note, suspension_reason, suspended_at, rejection_reason").eq("id", vendor.id).single(),
    client.from("vendor_status_history").select("id, field, from_value, to_value, reason, created_at").eq("vendor_id", vendor.id).order("created_at", { ascending: false }).limit(30),
  ]);
  return {
    lang, documents, config,
    status: vendor.status, verification: vendor.verification_status, graceUntil: vendor.grace_until,
    note: (extra.data?.verification_note as string | null) ?? null,
    suspension: (extra.data?.suspension_reason as string | null) ?? null,
    history: (history.data ?? []) as Array<{ id: string; field: string; from_value: string | null; to_value: string; reason: string | null; created_at: string }>,
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const lang = requireLang(params);
  const { client } = createSupabaseServerClient(request);
  if (!client) return data({ ok: false, reason: "db" }, { status: 503 });
  await requirePanelAccess(client, lang, "vendor", request);
  // switched into this merchant: no money or identity actions, whatever the URL said
  if (clientSwitch(client)) throw redirect(`/${lang}/vendor?switch=blocked`);
  const { data: res, error } = await client.rpc("fn_vendor_resubmit_verification");
  if (error) return data({ ok: false, reason: await databaseError(error, { request, status: 400 }, error.message.includes("store_suspended") ? "store_suspended" : undefined) }, { status: 400 });
  const r = res as { ok: boolean; reason?: string };
  return r.ok ? { ok: true as const } : data({ ok: false, reason: r.reason ?? "failed" }, { status: 400 });
}

export default function VendorVerification({ loaderData }: Route.ComponentProps) {
  const { t, i18n } = useTranslation();
  const en = i18n.language?.startsWith("en");
  const { lang, documents, config, status, verification, note, suspension, history, graceUntil } = loaderData;
  const fetcher = useFetcher<typeof action>();
  useActionToast(fetcher, { success: t("verify.resubmitted") });
  const revalidator = useRevalidator();
  const suspended = status === "suspended";
  const states = documentRowStates(documents);
  const done = states.filter((s) => s === "verified" || s === "pending").length;
  const rejected = states.filter((s) => s === "rejected").length;
  // older ID uploads without a side still count (idSides), like the review does
  const sides = idSides(documents.filter((d) => d.type === "national_id"));
  const missing = (sides.front ? 0 : 1) + (sides.back ? 0 : 1) + states.slice(2).filter((s) => s === "missing").length;
  const canResubmit = !suspended && ["unverified", "needs_changes", "rejected", "grace_expired"].includes(verification);
  const graceActive = !suspended && status === "active" && verification !== "verified"
    && isGraceActive({ verification_status: verification, grace_until: graceUntil });
  const days = graceActive ? graceDaysLeft({ grace_until: graceUntil }) : 0;
  const urgent = graceActive && days <= 7;
  const date = graceUntil
    ? new Date(graceUntil).toLocaleDateString(en ? "en-GB" : "ar-EG-u-nu-latn", { day: "numeric", month: "long", year: "numeric" })
    : "";

  const head = suspended
    ? { tone: "border-danger/40 bg-danger-soft", title: t("verify.state.suspended"), body: suspension }
    : verification === "verified"
      ? { tone: "border-success/40 bg-success-soft", title: t("verify.state.verified"), body: null }
      : graceActive
        ? { tone: urgent ? "border-danger/30 bg-danger-soft" : "border-border bg-surface", title: t("verify.graceTitle", { date }), body: t("verify.graceBody") }
        : { tone: verification === "needs_changes" || verification === "grace_expired" ? "border-warning bg-warning-soft" : "border-border bg-surface",
            title: t(`verify.state.${verification}`), body: note };
  const ring = urgent ? "var(--color-danger)" : "var(--color-featured)";
  const pct = Math.min(100, Math.round((days / 90) * 100));
  const blockReason = missing > 0 ? t("verify.blockMissing", { count: missing }) : rejected > 0 ? t("verify.replaceFirst") : null;

  return (
    <div className="mx-auto flex w-full max-w-[980px] flex-col gap-5">
      <h1 className="text-xl font-black text-text">{t("verify.title")}</h1>

      <section className={`flex flex-wrap items-center gap-4 rounded-2xl border p-4 sm:p-5 ${head.tone}`} role={suspended || verification === "needs_changes" ? "alert" : undefined}>
        {graceActive ? (
          <span aria-hidden="true" className="flex size-14 shrink-0 items-center justify-center rounded-full"
            style={{ background: `conic-gradient(${ring} 0 ${pct}%, color-mix(in srgb, ${ring} 22%, transparent) ${pct}% 100%)` }}>
            <span className={`num flex size-11 items-center justify-center rounded-full bg-surface text-base font-black ${urgent ? "text-danger" : "text-warning-strong"}`}>{days}</span>
          </span>
        ) : (
          <span aria-hidden="true" className="flex size-12 shrink-0 items-center justify-center rounded-full bg-surface">
            {verification === "verified" ? <CheckIcon className="size-6 text-success-strong" /> : suspended ? <AlertIcon className="size-6 text-danger" /> : <ShieldIcon className="size-6 text-action" />}
          </span>
        )}
        <div className="flex min-w-56 flex-1 flex-col gap-0.5">
          <p className="text-base font-black text-text">{head.title}</p>
          {head.body ? <p className="whitespace-pre-line text-sm text-text-muted">{head.body}</p> : null}
          {suspended ? <p className="text-xs font-bold text-danger">{t("verify.suspendedHelp")}</p> : null}
          {!suspended && verification === "needs_changes" ? (
            <Link to={`/${lang}/vendor/profile`} className="w-fit text-xs font-bold text-action hover:underline">{t("verify.editInfo")}</Link>
          ) : null}
        </div>
        {verification !== "verified" ? (
          <span className="num text-sm font-extrabold text-text-muted">{t("verify.docsDone", { done, total: states.length })}</span>
        ) : null}
      </section>

      <section className="overflow-hidden rounded-2xl border border-border bg-surface">
        <h2 className="px-4 py-3 text-base font-black text-text">{t("verify.requiredDocs")}</h2>
        <DocumentRows config={config} documents={documents} readOnly={suspended} onChanged={() => void revalidator.revalidate()} />
      </section>

      {canResubmit ? (
        <fetcher.Form method="post" className="flex flex-wrap items-center gap-3">
          <Button type="submit" loading={fetcher.state !== "idle"} disabled={Boolean(blockReason)}>{t("verify.resubmit")}</Button>
          <p className="text-sm text-text-muted">{blockReason ?? t("verify.resubmitHint")}</p>
        </fetcher.Form>
      ) : null}

      {history.length ? (
        <details className="rounded-2xl border border-border bg-surface">
          <summary className="flex cursor-pointer items-center gap-2 px-4 py-3 text-sm font-extrabold text-text">
            {t("verify.history")} <span className="num rounded-full bg-surface-alt px-2 text-2xs text-text-muted">{history.length}</span>
          </summary>
          <ol className="divide-y divide-border border-t border-border">
            {history.map((h) => (
              <li key={h.id} className="flex flex-col gap-0.5 px-4 py-2.5 text-sm">
                <span className="font-bold text-text">
                  {t(h.field === "status" ? "verify.histStatus" : "verify.histVerification")}: {t(`verify.value.${h.to_value}`, h.to_value)}
                </span>
                {h.reason ? <span className="text-xs text-text-muted">{h.reason}</span> : null}
                <span className="num text-2xs text-text-faint">{new Date(h.created_at).toLocaleString(en ? "en-GB" : "ar-EG-u-nu-latn")}</span>
              </li>
            ))}
          </ol>
        </details>
      ) : null}
    </div>
  );
}

/** H-06: friendly route error page (500s log a CORERR id; 403/404 keep their message) */
export function ErrorBoundary() {
  return <RouteErrorBoundary />;
}

/** H-24: shown while the client hydrates / while the loader streams — stable shapes, CLS 0. */
export function HydrateFallback() {
  return <VendorVerificationSkeleton />;
}
