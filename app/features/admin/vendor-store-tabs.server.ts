import type { SupabaseClient } from "@supabase/supabase-js";
import { loadVendorCommission } from "./commission.server";
import type { CommissionData } from "./commission.shared";

/**
 * Store page tabs (Admin → Stores → one store). Everything about a store lives here; the
 * owner's user profile keeps only their personal account. Finance tabs (orders,
 * withdrawals, finance) exist only for viewers allowed to see store finance.
 */
export const STORE_TABS = ["overview", "registration", "store", "stats", "orders", "withdrawals", "finance"] as const;
export type StoreTab = (typeof STORE_TABS)[number];
const FINANCE_TABS: StoreTab[] = ["orders", "withdrawals", "finance"];

export function storeTabs(finance: boolean): StoreTab[] {
  return STORE_TABS.filter((tab) => finance || !FINANCE_TABS.includes(tab));
}

const PAGE = 20;

export interface StoreTabData {
  tab: StoreTab;
  overview: Record<string, unknown> | null;
  commissions: CommissionData | null;
  badges: Array<{ id: string; name_ar: string; name_en: string; icon: string; color: string; description_ar: string; description_en: string }>;
  orders: Array<Record<string, unknown>>;
  ordersTotal: number;
  page: number;
  perPage: number;
  withdrawals: Array<Record<string, unknown>>;
  transactions: Array<Record<string, unknown>>;
  history: Array<{ id: string; field: string; from_value: string | null; to_value: string; reason: string | null; created_at: string; actor_name: string | null }>;
}

export async function loadStoreTab(client: SupabaseClient, vendorId: string, url: URL, finance: boolean): Promise<StoreTabData> {
  const allowed = storeTabs(finance);
  const requested = url.searchParams.get("tab") ?? "overview";
  const tab = (allowed.includes(requested as StoreTab) ? requested : "overview") as StoreTab;
  const page = Math.max(1, Math.min(100_000, Math.trunc(Number(url.searchParams.get("page"))) || 1));
  const out: StoreTabData = {
    tab, overview: null, commissions: null, badges: [], orders: [], ordersTotal: 0, page, perPage: PAGE,
    withdrawals: [], transactions: [], history: [],
  };

  if (tab === "stats" || tab === "finance" || tab === "overview") {
    const { data } = await client.rpc("fn_admin_vendor_overview", { p_vendor: vendorId });
    out.overview = (data as Record<string, unknown> | null) ?? null;
  }

  if (tab === "store") {
    const [commissions, { data: badges }] = await Promise.all([
      finance ? loadVendorCommission(client, vendorId) : Promise.resolve(null),
      client.from("vendor_badges").select("badges(id, name_ar, name_en, icon, color, description_ar, description_en)").eq("vendor_id", vendorId),
    ]);
    out.commissions = commissions;
    out.badges = ((badges ?? []) as unknown as Array<{ badges: StoreTabData["badges"][number] | null }>)
      .map((b) => b.badges).filter((b): b is StoreTabData["badges"][number] => b !== null);
  }

  if (tab === "registration") {
    const { data: hist } = await client.from("vendor_status_history").select("id, field, from_value, to_value, reason, created_at, actor")
      .eq("vendor_id", vendorId).order("created_at", { ascending: false }).limit(50);
    const rows = (hist ?? []) as Array<{ id: string; field: string; from_value: string | null; to_value: string; reason: string | null; created_at: string; actor: string | null }>;
    const actorIds = [...new Set(rows.map((r) => r.actor).filter((a): a is string => Boolean(a)))];
    const { data: actors } = actorIds.length ? await client.from("profiles").select("id, full_name").in("id", actorIds) : { data: [] };
    const nameOf = new Map(((actors ?? []) as Array<{ id: string; full_name: string }>).map((a) => [a.id, a.full_name]));
    out.history = rows.map(({ actor, ...r }) => ({ ...r, actor_name: actor ? nameOf.get(actor) ?? null : null }));
  }

  if (finance && tab === "orders") {
    const from = (page - 1) * PAGE;
    const res = await client.from("order_vendor_groups")
      .select("id, status, items_subtotal_piastres, discount_piastres, commission_piastres, created_at, delivered_at, cancelled_at, orders(number, payment_method, payment_status, ship_name)", { count: "exact" })
      .eq("vendor_id", vendorId).order("created_at", { ascending: false }).order("id").range(from, from + PAGE - 1);
    out.orders = (res.data ?? []) as Array<Record<string, unknown>>;
    out.ordersTotal = res.count ?? 0;
  }

  if (finance && (tab === "withdrawals" || tab === "finance")) {
    const [w, tx] = await Promise.all([
      client.from("withdrawal_requests").select("id, amount_piastres, method, status, created_at, reviewed_at, cancel_reason")
        .eq("vendor_id", vendorId).order("created_at", { ascending: false }).limit(tab === "finance" ? 5 : 50),
      client.from("wallet_transactions").select("id, type, amount_piastres, reference, reason, created_at")
        .eq("vendor_id", vendorId).order("created_at", { ascending: false }).limit(tab === "finance" ? 8 : 100),
    ]);
    out.withdrawals = (w.data ?? []) as Array<Record<string, unknown>>;
    out.transactions = (tx.data ?? []) as Array<Record<string, unknown>>;
  }
  return out;
}
