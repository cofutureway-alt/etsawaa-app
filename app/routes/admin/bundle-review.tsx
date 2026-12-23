import { useEffect, useState } from "react";
import { Link, data, useFetcher } from "react-router";
import { useTranslation } from "react-i18next";
import type { Route } from "./+types/bundle-review";
import { PanelBundleSkeleton } from "~/skeletons/bundles";
import { requireLang } from "~/lib/lang.server";
import { createSupabaseServerClient } from "~/lib/supabase/server";
import { requirePanelAccess } from "~/lib/auth/guards";
import { canAny } from "~/lib/permissions";
import { axesOf, bundleDate, money, percentOff, pick, type Bundle, type BundleItem } from "~/features/bundles/api";
import { BundleCard } from "~/components/bundles/BundleCard";
import { BundleChip, PanelCard, panelField } from "~/components/bundles/BundleBits";
import { MediaImg } from "~/components/catalog/MediaImg";
import { Button, Dialog, useToast } from "~/components/ui";
import { CheckIcon, ChevronLeftIcon, ChevronRightIcon, PencilIcon, XIcon } from "~/components/ui/icons";
import { RouteErrorBoundary } from "~/components/layout/RouteErrorBoundary";

export async function loader({ request, params }: Route.LoaderArgs) {
  const lang = requireLang(params);
  const { client } = createSupabaseServerClient(request);
  if (!client) throw new Response("db", { status: 503 });
  const viewer = await requirePanelAccess(client, lang, "admin", request);
  if (!/^[0-9a-f-]{36}$/i.test(params.id ?? "")) throw new Response("Not Found", { status: 404 });
  const { data: bundle, error } = await client.rpc("fn_admin_bundle", { p_id: params.id });
  if (error) throw new Error(error.message);
  if (!bundle) throw new Response("Not Found", { status: 404 });
  return { lang, bundle: bundle as Bundle, canReview: canAny(viewer.profile.role, viewer.permissions ?? [], ["products.review"]) };
}

type ActionResult = { ok: boolean; reason?: string; decision: string };

export async function action({ request, params }: Route.ActionArgs) {
  const lang = requireLang(params);
  const { client } = createSupabaseServerClient(request);
  if (!client) return data<ActionResult>({ ok: false, decision: "" }, { status: 503 });
  await requirePanelAccess(client, lang, "admin", request);
  const form = await request.formData();
  const decision = String(form.get("decision") ?? "");
  // the database checks products.review itself
  const { data: res, error } = await client.rpc("fn_admin_review_bundle", { p_id: params.id, p_decision: decision, p_note: String(form.get("note") ?? "") });
  if (error) return data<ActionResult>({ ok: false, decision }, { status: 400 });
  return data<ActionResult>({ ...(res as { ok: boolean; reason?: string }), decision });
}

export default function AdminBundleReview({ loaderData }: Route.ComponentProps) {
  const { lang, bundle: b, canReview } = loaderData;
  const { t } = useTranslation();
  const toast = useToast();
  const fetcher = useFetcher<ActionResult>();
  const [note, setNote] = useState("");
  const [asked, setAsked] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const busy = fetcher.state !== "idle";
  const result = fetcher.data;
  useEffect(() => {
    if (!result) return;
    if (result.ok) { toast.showToast("success", t(`abundles.done.${result.decision}`)); setNote(""); setAsked(false); }
    else toast.showToast("error", t(result.reason ? `abundles.err.${result.reason}` : "errors.generic", { defaultValue: t("errors.generic") }));
  }, [result]); // eslint-disable-line react-hooks/exhaustive-deps

  const decide = (decision: "approve" | "changes" | "reject") => {
    if (decision !== "approve" && !note.trim()) { setAsked(true); document.getElementById("bundle-note")?.focus(); return; }
    if (decision === "reject" && !rejecting) { setRejecting(true); return; }
    setRejecting(false);
    void fetcher.submit({ decision, note }, { method: "post" });
  };
  const Back = lang === "en" ? ChevronLeftIcon : ChevronRightIcon;
  const sep = lang === "en" ? ", " : "، ";
  const options = (i: BundleItem) => {
    const { colors, sizes } = axesOf((i.variants ?? []).filter((v) => v.allowed));
    return { colors: colors.map((c) => pick(lang, c.ar, c.en)).join(sep) || "—", sizes: sizes.map((s) => pick(lang, s.ar, s.en)).join(sep) || "—" };
  };
  const product = (i: BundleItem) => (
    <div className="flex items-center gap-3">
      <MediaImg path={i.image ?? ""} alt="" width={52} height={52} className="size-[52px] shrink-0 rounded-md border border-border" />
      <div className="min-w-0">
        <Link to={`/${lang}/admin/products/${i.product_id}`} className="text-sm font-extrabold leading-snug text-text hover:text-action">{pick(lang, i.name_ar, i.name_en)}</Link>
        <p className={`text-2xs font-extrabold ${i.approved ? "text-success-strong" : "text-danger"}`}>{t(i.approved ? "abundles.approved" : "abundles.notApproved")}</p>
      </div>
    </div>
  );
  const period = [b.starts_at ? t("abundles.from", { date: bundleDate(b.starts_at, lang) }) : "", b.ends_at ? t("abundles.until", { date: bundleDate(b.ends_at, lang) }) : ""].filter(Boolean).join(" ") || t("abundles.always");
  const pending = b.status === "pending";
  const wide = "flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-md text-sm font-extrabold transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <div className="flex flex-col gap-[18px]">
      <div>
        <Link to={`/${lang}/admin/bundles`} className="mb-2 inline-flex min-h-8 items-center gap-1.5 text-xs font-bold text-text-muted hover:text-action"><Back className="size-4" />{t("abundles.title")}</Link>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl font-black text-text sm:text-2xl">{pick(lang, b.name_ar, b.name_en)}</h1>
            <p className="mt-1 text-sm text-text-muted">
              <Link to={`/${lang}/admin/vendors/${b.vendor.id}`} className="hover:text-action">{t("bundles.storeName", { store: pick(lang, b.vendor.name_ar, b.vendor.name_en) })}</Link>
              {b.submitted_at ? <span className="num"> · {t("abundles.sent", { date: new Date(b.submitted_at).toLocaleString(lang === "en" ? "en-EG" : "ar-EG-u-nu-latn", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Cairo" }) })}</span> : null}
            </p>
          </div>
          <BundleChip state={b.state} />
        </div>
      </div>

      <div className="grid items-start gap-[18px] lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-[18px]">
          <section className="overflow-hidden rounded-lg border border-border bg-surface shadow-1">
            <h2 className="p-4 text-lg font-black text-text">{t("abundles.items")}</h2>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full border-collapse text-sm">
                <thead><tr className="border-b border-border bg-[#f9f5f5]">{["product", "colors", "sizes", "stock", "qty", "price"].map((c) => <th key={c} scope="col" className="whitespace-nowrap px-4 py-3 text-start text-xs font-extrabold text-text-muted">{t(`abundles.${c}`)}</th>)}</tr></thead>
                <tbody>
                  {b.items.map((i) => {
                    const o = options(i);
                    return (
                      <tr key={i.product_id} className="border-b border-border last:border-b-0">
                        <td className="px-4 py-3">{product(i)}</td>
                        <td className="max-w-[180px] px-4 py-3 leading-relaxed text-text">{o.colors}</td>
                        <td className="max-w-[150px] px-4 py-3 text-text">{o.sizes}</td>
                        <td className={`num px-4 py-3 ${i.stock < i.qty ? "font-extrabold text-danger" : "text-text"}`}>{i.stock}</td>
                        <td className="num px-4 py-3 text-text">{i.qty}</td>
                        <td className="num whitespace-nowrap px-4 py-3 font-extrabold text-text">{money(i.unit ?? 0, lang)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <ul className="divide-y divide-border border-t border-border md:hidden">
              {b.items.map((i) => {
                const o = options(i);
                return (
                  <li key={i.product_id} className="p-4">
                    {product(i)}
                    <dl className="num mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                      {([["colors", o.colors], ["sizes", o.sizes], ["stock", i.stock], ["qty", i.qty], ["price", money(i.unit ?? 0, lang)]] as const).map(([k, v]) => <div key={k} className="flex gap-1.5"><dt className="shrink-0 text-text-muted">{t(`abundles.${k}`)}:</dt><dd className="font-bold text-text">{v}</dd></div>)}
                    </dl>
                  </li>
                );
              })}
            </ul>
          </section>

          <PanelCard title={t("abundles.data")}>
            <p className="whitespace-pre-line text-sm leading-relaxed text-text">{b.description || t("abundles.noDesc")}</p>
            <p dir="rtl" className="mt-3 text-sm text-text-muted">{b.name_ar}</p>
            <p dir="ltr" className="mt-1 text-start text-sm text-text-muted rtl:text-end">{b.name_en}</p>
          </PanelCard>

          <PanelCard title={t("abundles.priceTitle")}>
            <dl className="num flex flex-col gap-3 text-sm">
              <div className="flex justify-between gap-3 text-text"><dt>{t("vbundles.form.total")}</dt><dd>{money(b.total, lang)}</dd></div>
              <div className="flex justify-between gap-3 text-lg font-black text-action"><dt>{t("vbundles.form.priceTitle")}</dt><dd>{money(b.price ?? 0, lang)}</dd></div>
              <div className="flex justify-between gap-3 font-extrabold text-success-strong"><dt>{t("abundles.saving")}</dt><dd>{money(b.save ?? 0, lang)} ({percentOff(b.price ?? 0, b.total)}%)</dd></div>
              <div className="flex justify-between gap-3 text-text-muted"><dt>{t("abundles.period")}</dt><dd className="text-end">{period}</dd></div>
            </dl>
          </PanelCard>
        </div>

        <aside className="flex min-w-0 flex-col gap-[18px] lg:sticky lg:top-20">
          {canReview && (pending || b.status === "approved") ? (
            <PanelCard title={t("abundles.decision")}>
              <label htmlFor="bundle-note" className="text-sm font-extrabold text-text">{t("abundles.note")}</label>
              <textarea id="bundle-note" rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("abundles.notePh")} aria-invalid={asked && !note.trim()}
                className={`${panelField} mt-1.5 resize-y py-2.5 leading-relaxed ${asked && !note.trim() ? "!border-danger" : ""}`} />
              {asked && !note.trim() ? <p role="alert" className="mt-1 text-xs font-bold text-danger">{t("abundles.err.note_required")}</p> : null}
              <div className="mt-3 flex flex-col gap-3">
                {pending ? <button type="button" disabled={busy} onClick={() => decide("approve")} className={`${wide} min-h-12 bg-action text-on-action hover:bg-action-hover`}><CheckIcon className="size-4" />{t("abundles.approve")}</button> : null}
                <button type="button" disabled={busy} onClick={() => decide("changes")} className={`${wide} border border-border-strong text-text hover:bg-surface-tint`}><PencilIcon className="size-4" />{t("abundles.changes")}</button>
                <button type="button" disabled={busy} onClick={() => decide("reject")} className={`${wide} border border-border-strong text-danger hover:bg-danger-soft`}><XIcon className="size-4" />{t("abundles.reject")}</button>
              </div>
            </PanelCard>
          ) : !canReview ? <p className="rounded-lg border border-border bg-surface p-4 text-sm text-text-muted">{t("abundles.noReview")}</p> : null}
          {b.review_note ? <p className="rounded-lg border border-border bg-surface p-4 text-sm font-bold text-text"><bdi>{t("abundles.lastNote", { note: b.review_note })}</bdi></p> : null}
          <div>
            <p className="mb-2 text-xs font-extrabold text-text-muted">{t("abundles.preview")}</p>
            <BundleCard bundle={b} lang={lang} preview imageClass="h-[220px]" />
          </div>
        </aside>
      </div>

      <Dialog open={rejecting} onClose={() => setRejecting(false)} title={t("abundles.rejectTitle")}>
        <p className="text-sm leading-relaxed text-text-muted">{t("abundles.rejectBody")}</p>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setRejecting(false)}>{t("common.cancel")}</Button>
          <Button onClick={() => decide("reject")}>{t("abundles.reject")}</Button>
        </div>
      </Dialog>
    </div>
  );
}

export function ErrorBoundary() {
  return <RouteErrorBoundary />;
}

export function HydrateFallback() {
  return <PanelBundleSkeleton />;
}
