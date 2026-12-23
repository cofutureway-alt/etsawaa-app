import { useEffect, useMemo, useState } from "react";
import type { Route } from "./+types/products";
import { Link, data, useFetcher, useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import {
  Badge,
  Button,
  Card,
  CardBody,
  DataTable,
  Dialog,
  EmptyState,
  useToast,
  CopyIcon,
  TrashIcon,
} from "~/components/ui";
import { AlertIcon, LayersIcon, PackageIcon, StarIcon } from "~/components/ui/icons";
import { MediaImg } from "~/components/catalog/MediaImg";
import type { Bundle } from "~/features/bundles/api";
import { Rating } from "~/components/ui/Rating";
import { formatPiastres } from "~/lib/money";
import { requireLang } from "~/lib/lang.server";
import { createSupabaseServerClient } from "~/lib/supabase/server";
import { requirePanelAccess } from "~/lib/auth/guards";
import { fetchVendorRow } from "~/features/vendor/api";
import { publicMediaUrl } from "~/lib/media.shared";
import { RouteErrorBoundary } from "~/components/layout/RouteErrorBoundary";
import { ListSkeleton, useListLoading } from "~/components/ui/ListLoading";
import { VendorProductsSkeleton } from "~/skeletons/vendor/products";


/**
 * Vendor product list (V-18): status filter tabs + search, badges, clone
 * (draft "(copy)" with unique SKUs) and soft archive with confirmation.
 */

export interface ProductListRow {
  id: string;
  name_ar: string;
  name_en: string;
  status: "draft" | "pending" | "approved" | "rejected";
  rejection_reason: string | null;
  review_note: string | null;
  rejected_final: boolean;
  updated_at: string;
  media_path: string | null;
  /** cheapest price a buyer pays now, and the regular price it is cut from */
  price_now: number | null;
  price_before: number | null;
  stock: number;
  /** live colour/size rows (stock is per row) */
  offers: number;
  sold: number;
  revenue: number;
  rating_avg: number | null;
  rating_count: number;
  category: string;
  /** pinned to the home page with a level reward slot */
  featured: boolean;
  /** how many of the store's bundles hold it */
  bundles: number;
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const lang = requireLang(params);
  const { client } = createSupabaseServerClient(request);
  if (!client) {
    throw Response.redirect(new URL(`/${lang}/auth/login?error=db`, request.url).toString(), 302);
  }
  const viewer = await requirePanelAccess(client, lang, "vendor", request);
  const vendor = await fetchVendorRow(client, viewer.user.id);
  if (!vendor) {
    throw Response.redirect(new URL(`/${lang}/vendor/onboarding`, request.url).toString(), 302);
  }

  const status = new URL(request.url).searchParams.get("status") ?? "";
  const allowed = ["draft", "pending", "approved", "rejected"];
  let query = client
    .from("products")
    .select(
      `id, name_ar, name_en, status, rejection_reason, review_note, rejected_final, updated_at, featured_by_vendor,
       leaf_category_id, categories:leaf_category_id(name_ar, name_en),
       product_media(path, position, kind),
       variants(price_piastres, sale_price_piastres, sale_starts_at, sale_ends_at, stock, is_active, deleted_at)`,
    )
    .eq("vendor_id", vendor.id)
    .is("deleted_at", null)
    .order("updated_at", { ascending: false })
    .limit(200);
  void allowed;

  const [{ data: products }, { data: slots }, { data: soldRows }, { data: reviewRows }, { data: bundles }] = await Promise.all([
    query,
    // home-featured allowance from the store's current level (0 = no reward)
    client.rpc("fn_vendor_my_featured_slots", { p_vendor: vendor.id }),
    // units + revenue per product (own order lines; cancelled orders excluded)
    client.from("order_items").select("product_id, qty, line_total_piastres, orders!inner(status)")
      .eq("vendor_id", vendor.id).neq("orders.status", "cancelled").limit(5000),
    client.from("reviews").select("product_id, rating").eq("vendor_id", vendor.id).eq("status", "published").limit(5000),
    client.rpc("fn_vendor_bundles"),
  ]);
  const inBundles = new Map<string, number>();
  for (const b of (bundles ?? []) as Bundle[]) for (const i of b.items) inBundles.set(i.product_id, (inBundles.get(i.product_id) ?? 0) + 1);
  const sold = new Map<string, { qty: number; revenue: number }>();
  for (const r of (soldRows ?? []) as Array<{ product_id: string; qty: number; line_total_piastres: number }>) {
    const cur = sold.get(r.product_id) ?? { qty: 0, revenue: 0 };
    cur.qty += r.qty; cur.revenue += r.line_total_piastres; sold.set(r.product_id, cur);
  }
  const ratings = new Map<string, number[]>();
  for (const r of (reviewRows ?? []) as Array<{ product_id: string; rating: number }>) {
    ratings.set(r.product_id, [...(ratings.get(r.product_id) ?? []), Number(r.rating)]);
  }
  const now = Date.now();
  const rows: ProductListRow[] = (products ?? []).map((row: Record<string, unknown>) => {
    const media = Array.isArray(row.product_media)
      ? (row.product_media as Array<{ path: string; kind: string }>)
      : [];
    const first = media.find((m) => m.kind === "image") ?? media[0];
    type V = { price_piastres: number | null; sale_price_piastres: number | null; sale_starts_at: string | null; sale_ends_at: string | null; stock: number; is_active: boolean; deleted_at: string | null };
    const variants = (Array.isArray(row.variants) ? (row.variants as V[]) : []).filter((v) => !v.deleted_at && v.is_active);
    const onSale = (v: V) => v.sale_price_piastres != null && v.price_piastres != null && v.sale_price_piastres < v.price_piastres &&
      (!v.sale_starts_at || new Date(v.sale_starts_at).getTime() <= now) && (!v.sale_ends_at || new Date(v.sale_ends_at).getTime() > now);
    const offers = variants.filter((v) => v.price_piastres != null)
      .map((v) => ({ now: onSale(v) ? v.sale_price_piastres! : v.price_piastres!, regular: v.price_piastres! }))
      .sort((a, b) => a.now - b.now);
    const cat = row.categories as { name_ar: string; name_en: string } | null;
    const rs = ratings.get(row.id as string) ?? [];
    const sales = sold.get(row.id as string);
    return {
      id: row.id as string,
      name_ar: row.name_ar as string,
      name_en: row.name_en as string,
      status: row.status as ProductListRow["status"],
      rejection_reason: (row.rejection_reason as string | null) ?? null,
      review_note: (row.review_note as string | null) ?? null,
      rejected_final: Boolean(row.rejected_final),
      updated_at: row.updated_at as string,
      media_path: first?.path ?? null,
      price_now: offers[0]?.now ?? null,
      price_before: offers[0] && offers[0].regular > offers[0].now ? offers[0].regular : null,
      stock: variants.reduce((sum, v) => sum + Math.max(0, v.stock), 0),
      offers: variants.length,
      sold: sales?.qty ?? 0,
      revenue: sales?.revenue ?? 0,
      rating_avg: rs.length ? Math.round((rs.reduce((a, b) => a + b, 0) / rs.length) * 10) / 10 : null,
      rating_count: rs.length,
      category: cat ? (lang === "ar" ? cat.name_ar : cat.name_en) : "",
      featured: Boolean(row.featured_by_vendor),
      bundles: inBundles.get(row.id as string) ?? 0,
    };
  });
  // count across ALL products, not just the filtered tab
  const { count: featuredUsed } = await client.from("products").select("id", { count: "exact", head: true })
    .eq("vendor_id", vendor.id).eq("featured_by_vendor", true);

  return data({
    lang, rows, status, supabaseUrl: process.env.SUPABASE_URL ?? "", underReview: vendor.status === "pending",
    featuredSlots: Number(slots ?? 0), featuredUsed: featuredUsed ?? 0,
  });
}

type ActionData = { ok: true } | { ok: false; error: string };

export async function action({ request, params }: Route.ActionArgs) {
  const lang = requireLang(params);
  const { client } = createSupabaseServerClient(request);
  if (!client) return data<ActionData>({ ok: false, error: "db" }, { status: 503 });
  await requirePanelAccess(client, lang, "vendor", request);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const productId = String(form.get("productId") ?? "");

  if (intent === "clone") {
    const { error } = await client.rpc("fn_clone_product", { p_product_id: productId });
    if (error) return data<ActionData>({ ok: false, error: error.message }, { status: 400 });
    return { ok: true as const };
  }
  if (intent === "feature") {
    const { data: res, error } = await client.rpc("fn_vendor_set_featured", {
      p_product_id: productId, p_on: form.get("on") === "1",
    });
    if (error) return data<ActionData>({ ok: false, error: error.message }, { status: 400 });
    const r = res as { ok: boolean; reason?: string };
    return r.ok ? { ok: true as const } : data<ActionData>({ ok: false, error: r.reason ?? "rpc" }, { status: 400 });
  }
  if (intent === "archive") {
    const { error } = await client.rpc("fn_archive_product", { p_product_id: productId });
    if (error) return data<ActionData>({ ok: false, error: error.message }, { status: 400 });
    return { ok: true as const };
  }
  return data<ActionData>({ ok: false, error: "intent" }, { status: 400 });
}

const STATUS_FILTERS = ["", "draft", "pending", "approved", "rejected"] as const;

export default function VendorProducts({ loaderData }: Route.ComponentProps) {
  const listLoading = useListLoading();
  const { t } = useTranslation();
  const lang = loaderData.lang;
  const [, setSearchParams] = useSearchParams();
  const fetcher = useFetcher<ActionData>();
  const toast = useToast();
  const [confirmArchive, setConfirmArchive] = useState<ProductListRow | null>(null);
  const [lastHandled, setLastHandled] = useState<string | null>(null);

  /* one toast per completed action (no render-time side effects); the
     lastHandled guard makes the extra dep-triggered runs no-ops */
  useEffect(() => {
    if (fetcher.state !== "idle" || !fetcher.data) return;
    const stamp = fetcher.data.ok ? "ok" : fetcher.data.error;
    if (lastHandled === stamp) return;
    setLastHandled(stamp);
    if (fetcher.data.ok) toast.showToast("success", t("vendor.products.done"));
    else toast.showToast("error", fetcher.data.error === "no_featured_slots" ? t("vendor.products.noFeaturedSlots") : t("errors.generic"));
  }, [fetcher.state, fetcher.data, lastHandled, toast, t]);

  const status = loaderData.status;
  const [searchParams] = useSearchParams();
  const stockFilter = searchParams.get("stock") ?? "";
  const inTab = (row: ProductListRow, tabStatus: string, tabStock: string) =>
    tabStock === "out" ? row.offers > 0 && row.stock === 0
      : tabStock === "low" ? row.stock > 0 && row.stock <= 5
      : tabStatus ? row.status === tabStatus : true;
  const rows = useMemo(() => loaderData.rows.filter((row) => inTab(row, status, stockFilter)), [loaderData.rows, status, stockFilter]); // eslint-disable-line react-hooks/exhaustive-deps
  const all = loaderData.rows;
  // tabs replace the old count cards: status tabs + two stock tabs, each with its count
  const tabs = [
    { key: "all", status: "", stock: "", label: t("common.all") },
    { key: "approved", status: "approved", stock: "", label: t("vendorStates.status.approved") },
    { key: "pending", status: "pending", stock: "", label: t("vendorStates.status.pending") },
    { key: "draft", status: "draft", stock: "", label: t("vendorStates.status.draft") },
    { key: "rejected", status: "rejected", stock: "", label: t("vhome.needsChanges"), alert: true },
    { key: "out", status: "", stock: "out", label: t("vendor.products.kpi.out") },
    { key: "low", status: "", stock: "low", label: t("vendor.products.kpi.low") },
  ].map((tab) => ({ ...tab, n: all.filter((r) => inTab(r, tab.status, tab.stock)).length }))
    .filter((tab) => tab.key === "all" || tab.n > 0 || (tab.status && tab.status === status) || (tab.stock && tab.stock === stockFilter));
  // products picked for a new bundle, in the order they were picked
  const [picked, setPicked] = useState<string[]>([]);
  const pickedRows = picked.flatMap((id) => all.filter((r) => r.id === id && r.status === "approved"));
  const canPick = (row: ProductListRow) => row.status === "approved" && row.price_now != null && !loaderData.underReview;
  const label = (row: ProductListRow) => (lang === "ar" ? row.name_ar || row.name_en : row.name_en || row.name_ar) || t("vendor.products.untitled");
  const pickBox = (row: ProductListRow) => (
    <input type="checkbox" checked={picked.includes(row.id)} disabled={!canPick(row) || (picked.length >= 12 && !picked.includes(row.id))} aria-label={t("vproducts.selectOne", { name: label(row) })}
      onChange={() => setPicked((cur) => (cur.includes(row.id) ? cur.filter((x) => x !== row.id) : [...cur, row.id]))}
      className="size-5 shrink-0 cursor-pointer accent-action disabled:cursor-not-allowed disabled:opacity-40" />
  );
  const currentTab = stockFilter ? stockFilter : status || "all";
  const money = (p: number) => formatPiastres(p, lang === "en" ? "en" : "ar");
  const addButton = loaderData.underReview ? (
    <div className="flex flex-col items-end gap-1">
      <Button size="md" disabled aria-describedby="under-review-note">{t("vendor.products.new")}</Button>
      <p id="under-review-note" className="max-w-xs text-end text-xs font-bold text-warning-strong">{t("vendor.products.underReviewNote")}</p>
    </div>
  ) : (
    <Link to={`/${lang}/vendor/products/new`}>
      <Button size="md">{t("vendor.products.new")}</Button>
    </Link>
  );

  const tone = (s: ProductListRow["status"]) =>
    s === "approved" ? "success" : s === "pending" ? "warning" : s === "rejected" ? "danger" : "neutral";

  const rowActions = (row: ProductListRow) => (
    <div className="flex items-center justify-end gap-1.5">
      {row.status !== "rejected" || !row.rejected_final ? (
        <Link
          to={`/${lang}/vendor/products/${row.id}/edit`}
          className={`flex h-9 items-center rounded-lg px-3 text-xs font-extrabold whitespace-nowrap ${row.status === "rejected" ? "bg-action text-on-action hover:bg-action-hover" : "border border-border text-text hover:bg-surface-alt"}`}
        >
          {row.status === "rejected" ? t("vendor.products.fixNow") : t("common.edit")}
        </Link>
      ) : null}
      <details className="relative">
        <summary aria-label={t("vendor.products.more")} title={t("vendor.products.more")}
          className="flex size-9 cursor-pointer list-none items-center justify-center rounded-lg border border-border text-text-muted hover:bg-surface-alt hover:text-text [&::-webkit-details-marker]:hidden">
          <DotsIcon />
        </summary>
        <div className="absolute end-0 top-10 z-20 flex w-48 flex-col rounded-xl border border-border bg-surface p-1.5 shadow-[0_12px_32px_rgba(38,33,31,0.16)]">
          {row.status === "approved" && (row.featured || loaderData.featuredSlots > 0) ? (
            <fetcher.Form method="post">
              <input type="hidden" name="intent" value="feature" />
              <input type="hidden" name="productId" value={row.id} />
              <input type="hidden" name="on" value={row.featured ? "0" : "1"} />
              <button type="submit" className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-start text-sm font-bold text-text hover:bg-surface-alt">
                <StarIcon aria-hidden="true" className={`size-4 ${row.featured ? "fill-current text-featured" : ""}`} />
                {row.featured ? t("vendor.products.unfeature") : t("vendor.products.feature")}
              </button>
            </fetcher.Form>
          ) : null}
          <fetcher.Form method="post">
            <input type="hidden" name="intent" value="clone" />
            <input type="hidden" name="productId" value={row.id} />
            <button type="submit" className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-start text-sm font-bold text-text hover:bg-surface-alt">
              <CopyIcon aria-hidden="true" className="size-4" />{t("vendor.products.clone")}
            </button>
          </fetcher.Form>
          <button type="button" onClick={() => setConfirmArchive(row)}
            className="mt-1 flex w-full cursor-pointer items-center gap-2 rounded-lg border-t border-border px-2.5 py-2 text-start text-sm font-bold text-danger hover:bg-danger-soft">
            <TrashIcon aria-hidden="true" className="size-4" />{t("vendor.products.archive")}
          </button>
        </div>
      </details>
    </div>
  );

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-black text-text">{t("vendor.products.title")}</h1>
          <p className="mt-1 text-xs text-text-muted">{t(loaderData.underReview ? "vendor.products.subtitle" : "vproducts.selectHint")}</p>
        </div>
        {loaderData.featuredSlots > 0 ? (
          <span title={t("vendor.products.featuredHint")} className="flex h-9 items-center gap-1.5 rounded-full border border-featured/50 bg-warning-soft px-3 text-xs font-extrabold text-warning-strong">
            <StarIcon aria-hidden="true" className="size-4 fill-current text-featured" />
            {t("vendor.products.featuredSlots", { used: loaderData.featuredUsed, total: loaderData.featuredSlots })}
          </span>
        ) : null}
        {addButton}
      </div>

      {loaderData.underReview ? (
        <div role="status" className="flex items-start gap-2.5 rounded-lg border border-warning/50 bg-warning-soft p-3.5 text-sm font-bold text-text">
          <AlertIcon aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-warning-strong" />
          {t("vendor.products.underReviewNote")}
        </div>
      ) : null}

      <nav aria-label={t("vendor.products.filter")} className="-mx-3 overflow-x-auto px-3 [scrollbar-width:none] sm:mx-0 sm:px-0">
        <ul className="flex w-max gap-1 border-b border-border">
          {tabs.map((tab) => {
            const on = currentTab === tab.key;
            return (
              <li key={tab.key}>
                <button
                  type="button"
                  aria-current={on ? "page" : undefined}
                  onClick={() => setSearchParams(tab.status ? { status: tab.status } : tab.stock ? { stock: tab.stock } : {})}
                  className={`-mb-px flex h-11 cursor-pointer items-center gap-2 whitespace-nowrap border-b-2 px-3.5 text-sm font-extrabold transition-colors ${on ? "border-action text-text" : "border-transparent text-text-muted hover:text-text"}`}
                >
                  {tab.label}
                  <span className={`num rounded-full px-2 py-px text-2xs font-extrabold ${on ? "bg-action text-on-action" : tab.alert && tab.n > 0 ? "bg-danger-soft text-danger" : "bg-surface-alt text-text-muted"}`}>{tab.n}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      {listLoading ? <ListSkeleton chrome="toolbar" /> : rows.length === 0 ? (
        <Card>
          <CardBody>
            <EmptyState
              title={t("vendor.products.emptyTitle")}
              body={t("vendor.products.emptyBody")}
              action={addButton}
            />
          </CardBody>
        </Card>
      ) : (
        <DataTable
          rows={rows}
          rowKey={(row) => row.id}
          searchPlaceholder={t("vendor.products.search")}
          emptyTitle={t("vendor.products.emptySearch")}
          emptyBody={t("vendor.products.emptySearchBody")}
          cardTitle={(row) => (lang === "ar" ? row.name_ar : row.name_en)}
          rowClassName={(row) => (picked.includes(row.id) ? "bg-surface-tint" : "")}
          renderCard={(row) => (
            <div className={`rounded-lg border bg-surface p-3 shadow-1 ${picked.includes(row.id) ? "border-action !bg-surface-tint" : "border-border"}`}>
              <label className="flex cursor-pointer items-center gap-3">
                {pickBox(row)}
                <MediaImg path={row.media_path ?? ""} alt="" width={58} height={58} className="size-[58px] shrink-0 rounded-md border border-border" />
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 text-sm font-extrabold leading-snug text-text">{label(row)}</span>
                  <span className="num mt-0.5 block text-xs text-text-muted">{t("vendor.products.col.stock")} {row.stock}</span>
                </span>
                <strong className="num shrink-0 text-sm font-extrabold text-text">{row.price_now == null ? "—" : money(row.price_now)}</strong>
              </label>
              {row.status === "rejected" && row.rejection_reason ? <p className="mt-2 text-xs font-bold text-danger"><bdi>{row.rejection_reason}</bdi></p> : null}
              <div className="mt-3 flex items-center gap-2 border-t border-border pt-3">
                <Badge tone={tone(row.status)}>{t(`vendorStates.status.${row.status}`)}</Badge>
                {row.bundles > 0 ? <span className="num text-2xs font-bold text-ink">{t("vbundles.inBundles", { count: row.bundles })}</span> : null}
                <span className="ms-auto">{rowActions(row)}</span>
              </div>
            </div>
          )}
          columns={[
            { key: "pick", header: t("vproducts.select"), text: () => "", render: pickBox },
            {
              key: "name",
              header: t("vendor.products.col.name"),
              text: (row) => (row.name_ar + " " + row.name_en),
              render: (row) => (
                <div className="flex w-[clamp(200px,24vw,400px)] items-center gap-2.5">
                  <div className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-surface-tint text-text-faint">
                    {row.media_path ? (
                      <img
                        src={publicMediaUrl(loaderData.supabaseUrl, row.media_path)}
                        alt=""
                        width={40}
                        height={40}
                        loading="lazy"
                        draggable={false}
                        className="size-full object-cover"
                      />
                    ) : <PackageIcon aria-hidden="true" className="size-5" />}
                  </div>
                  <div className="min-w-0">
                    <p className="line-clamp-2 text-sm font-bold leading-snug text-text">
                      {(lang === "ar" ? row.name_ar || row.name_en : row.name_en || row.name_ar) || t("vendor.products.untitled")}
                    </p>
                    {row.category ? <p className="truncate text-2xs text-text-muted">{row.category}</p> : null}
                    {row.status === "rejected" && row.rejection_reason ? (
                      <p className="line-clamp-2 text-2xs font-bold text-danger" title={row.rejection_reason}>
                        {row.rejected_final ? `${t("productReview.finalBadge")} — ` : ""}<bdi>{row.rejection_reason}</bdi>
                      </p>
                    ) : null}
                    {row.status === "approved" && row.review_note ? (
                      <p className="line-clamp-2 text-2xs font-bold text-warning-strong" title={row.review_note}>{t("productReview.notes")}: <bdi>{row.review_note}</bdi></p>
                    ) : null}
                  </div>
                </div>
              ),
            },
            {
              key: "status",
              header: t("vendor.products.col.status"),
              render: (row) => <Badge tone={tone(row.status)}>{t(`vendorStates.status.${row.status}`)}</Badge>,
              text: (row) => row.status,
            },
            {
              key: "price",
              header: t("vendor.products.col.price"),
              text: (row) => String(row.price_now ?? ""),
              render: (row) => row.price_now == null ? <span className="text-xs text-text-faint">—</span> : (
                <div className="flex flex-col">
                  <span className="num text-sm font-extrabold text-text">{money(row.price_now)}</span>
                  {row.price_before ? (
                    <span className="num relative inline-block text-2xs leading-none text-text-faint before:pointer-events-none before:absolute before:inset-x-[-2px] before:top-1/2 before:h-[1.5px] before:-translate-y-1/2 before:rounded-full before:bg-current before:content-['']">
                      {money(row.price_before)}
                    </span>
                  ) : null}
                </div>
              ),
            },
            {
              key: "stock",
              header: t("vendor.products.col.stock"),
              text: (row) => String(row.stock),
              render: (row) => (
                <div className="flex flex-col items-start gap-0.5">
                  <span className={`num rounded-full px-2 py-0.5 text-xs font-black ${row.offers === 0 ? "bg-surface-tint text-text-faint" : row.stock === 0 ? "bg-danger-soft text-danger" : row.stock <= 5 ? "bg-warning-soft text-warning-strong" : "bg-success-soft text-success-strong"}`}>
                    {row.offers === 0 ? "—" : row.stock === 0 ? t("vendor.products.outOfStock") : row.stock}
                  </span>
                  {row.offers > 1 ? <span className="num text-2xs text-text-faint">{t("vendor.products.offers", { count: row.offers })}</span> : null}
                </div>
              ),
            },
            {
              key: "sales",
              header: t("vendor.products.col.sales"),
              text: (row) => String(row.sold),
              render: (row) => (
                <div className="flex flex-col">
                  <span className="num text-sm font-bold text-text">{row.sold}</span>
                  {row.revenue > 0 ? <span className="num text-2xs text-text-muted">{money(row.revenue)}</span> : null}
                  {row.rating_count > 0 ? (
                    <span className="mt-0.5 inline-flex items-center gap-1 text-2xs font-bold text-text-muted">
                      <StarIcon aria-hidden="true" className="size-3 fill-current text-featured" />
                      <span className="num">{row.rating_avg?.toFixed(1)} ({row.rating_count})</span>
                    </span>
                  ) : null}
                </div>
              ),
            },
            {
              key: "bundles",
              header: t("vproducts.bundles"),
              text: () => "",
              render: (row) => <span className="num whitespace-nowrap text-xs font-bold text-ink">{row.status !== "approved" ? t("vproducts.afterApproval") : row.bundles > 0 ? t("vbundles.inBundles", { count: row.bundles }) : "—"}</span>,
            },
            {
              key: "actions",
              header: t("vendor.products.col.actions"),
              text: () => "",
              render: rowActions,
            },
          ]}
        />
      )}

      {pickedRows.length > 0 ? (
        <div className="sticky bottom-[calc(var(--bottom-nav-h,0px)+var(--bottom-nav-clear,0px)+10px)] z-20 flex flex-wrap items-center gap-3 rounded-lg bg-ink p-3 text-white shadow-[0_8px_28px_rgb(0_0_0/0.25)] sm:gap-4 sm:p-[18px] md:bottom-4">
          <span className="hidden gap-1.5 sm:flex">
            {pickedRows.slice(0, 5).map((r) => <MediaImg key={r.id} path={r.media_path ?? ""} alt="" width={44} height={44} className="size-11 rounded-md" />)}
          </span>
          <span className="min-w-0 flex-1" aria-live="polite">
            <strong className="num block text-sm font-black sm:text-base">{t("vproducts.selected", { count: pickedRows.length })}</strong>
            <span className="num text-xs text-white/85">{pickedRows.length < 2 ? t("vproducts.selectMore") : t("vproducts.selectedTotal", { amount: money(pickedRows.reduce((sum, r) => sum + (r.price_now ?? 0), 0)) })}</span>
          </span>
          <button type="button" onClick={() => setPicked([])} className="min-h-11 cursor-pointer rounded-md border border-white/50 px-3 text-xs font-extrabold transition-colors duration-150 hover:bg-white/10 sm:px-[18px] sm:text-sm">{t("vproducts.clear")}</button>
          {pickedRows.length > 1 ? (
            <Link to={`/${lang}/vendor/bundles/new?products=${pickedRows.map((r) => r.id).join(",")}`} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-featured px-4 text-sm font-extrabold text-ink transition-opacity duration-150 hover:opacity-90 max-sm:w-full sm:px-[18px]">
              <LayersIcon className="size-4.5" />{t("vproducts.create")}
            </Link>
          ) : null}
        </div>
      ) : null}

      <Dialog
        open={confirmArchive !== null}
        onClose={() => setConfirmArchive(null)}
        title={t("vendor.products.archiveConfirmTitle")}
      >
        <div className="flex flex-col gap-4">
          <p className="text-sm text-text-muted">{t("vendor.products.archiveConfirmBody")}</p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirmArchive(null)}>
              {t("common.cancel")}
            </Button>
            <fetcher.Form method="post" onSubmit={() => setConfirmArchive(null)}>
              <input type="hidden" name="intent" value="archive" />
              <input type="hidden" name="productId" value={confirmArchive?.id ?? ""} />
              <Button type="submit">{t("vendor.products.archive")}</Button>
            </fetcher.Form>
          </div>
        </div>
      </Dialog>
    </div>
  );
}


/** H-06: friendly route error page (500s log a CORERR id; 403/404 keep their message) */
export function ErrorBoundary() {
  return <RouteErrorBoundary />;
}

/** H-24: shown while the client hydrates / while the loader streams — stable shapes, CLS 0. */
export function HydrateFallback() {
  return <VendorProductsSkeleton />;
}

function DotsIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" className="size-4">
      <path d="M5 12h.01M12 12h.01M19 12h.01" />
    </svg>
  );
}
