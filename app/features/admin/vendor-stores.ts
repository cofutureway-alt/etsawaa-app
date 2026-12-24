import type { VendorStatus } from "~/features/vendor/config";
import { isDay } from "~/lib/cairo-day";

export const STORE_STAGES = ["", "review", "active", "draft", "rejected", "suspended", "declined"] as const;
export const STORE_SORTS = ["new", "old", "sales", "commission", "orders", "products", "grace"] as const;
export const STORE_VERIFICATION = ["verified", "unverified", "soon", "expired", "submitted", "needs_changes", "rejected"] as const;
export const STORE_ACTIVITIES = ["sales", "noprod", "waiting", "published"] as const;
export const REGISTRATION_STEPS = ["store", "details", "verification", "documents", "terms"] as const;
export const STORE_PAGE_SIZE = 25;
export const MAX_VENDOR_SELECTION = 100;
export const REMINDER_CHANNELS = ["whatsapp", "sms", "email"] as const;

export type ReminderChannel = typeof REMINDER_CHANNELS[number];
export type ReminderKind = "completion" | "verification";
export type StoreStage = Exclude<typeof STORE_STAGES[number], "">;
export type StoreLang = "ar" | "en";

export interface StoreDirectoryRow {
  id: string;
  store_name_ar: string;
  store_name_en: string;
  slug: string;
  status: VendorStatus;
  verification_status: string;
  created_at: string;
  submitted_at: string | null;
  onboarding_step: number;
  grace_started_at: string | null;
  grace_until: string | null;
  logo_path: string | null;
  hidden_from_listings: boolean;
  owner_id: string;
  owner_email: string | null;
  owner_phone: string | null;
  governorate_ar: string | null;
  governorate_en: string | null;
  level_ar: string | null;
  level_en: string | null;
  id_status: "missing" | "verified" | "pending" | "rejected";
  legacy_id: boolean;
  selling: boolean;
  uploaded: number;
  pending_documents: number;
  published: number;
  drafts: number;
  pending_products: number;
  orders?: number;
  sales?: number;
  commission?: number;
}

export type StoreTotals = Record<StoreStage | "all" | "published" | "drafts" | "pending_products" | "recent", number>
  & Partial<Record<"orders" | "sales" | "commission" | "legacy", number>>;

export interface StoreDirectory {
  finance: boolean;
  total: number;
  totals: StoreTotals;
  rows: StoreDirectoryRow[];
}

export function redactDirectory(list: StoreDirectory, authorized: boolean): StoreDirectory {
  if (authorized && list.finance) return list;
  const { orders: _orders, sales: _sales, commission: _commission, ...totals } = list.totals ?? {};
  return {
    ...list, finance: false, totals,
    rows: list.rows.map(({ orders, sales, commission, ...row }) => row),
  };
}

export function uuid(value: string | null | undefined): value is string {
  return /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value ?? "");
}

/** A Hug employee ID, "none" (stores without an employee) or "". */
export function staffKey(value: string | null | undefined): string {
  return value === "none" || uuid(value) ? value : "";
}

export function vendorSelection(values: string[]): string[] {
  const ids = [...new Set(values)];
  return ids.length <= MAX_VENDOR_SELECTION && ids.every(uuid) ? ids : [];
}

export function directoryFilters(search: URLSearchParams, finance = true) {
  const oneOf = (key: string, values: readonly string[], fallback = "") => {
    const value = search.get(key) ?? "";
    return values.includes(value) ? value : fallback;
  };
  const sort = oneOf("sort", STORE_SORTS, "new");
  const activity = oneOf("activity", STORE_ACTIVITIES);
  const stage = search.get("stage") ?? search.get("status") ?? "";
  const verify = oneOf("verify", [...STORE_VERIFICATION, "grace_expired"]);
  return {
    stage: stage === "pending" ? "review" : (STORE_STAGES as readonly string[]).includes(stage) ? stage : "",
    verify: verify === "grace_expired" ? "expired" : verify,
    q: (search.get("q") ?? "").trim().slice(0, 160),
    gov: /^\d{1,5}$/.test(search.get("gov") ?? "") ? search.get("gov")! : "",
    activity: !finance && activity === "sales" ? "" : activity,
    sort: !finance && ["sales", "commission", "orders"].includes(sort) ? "new" : sort,
    day: isDay(search.get("day")) ? search.get("day")! : "",
    staff: staffKey(search.get("staff")),
  };
}

export function storeStage(row: Pick<StoreDirectoryRow, "status" | "legacy_id">): StoreStage {
  if (row.status === "pending" || row.legacy_id) return "review";
  return row.status;
}

export function registrationStep(step: number) {
  return Math.max(1, Math.min(5, step));
}

export function reminderKind(row: Pick<StoreDirectoryRow, "status" | "verification_status" | "grace_until">): ReminderKind | null {
  if (row.status === "draft" || row.status === "rejected") return "completion";
  if (row.status === "active" && row.verification_status !== "verified" && row.grace_until) return "verification";
  return null;
}

export function storeName(row: Pick<StoreDirectoryRow, "store_name_ar" | "store_name_en" | "slug">, lang: StoreLang) {
  return (lang === "ar" ? row.store_name_ar || row.store_name_en : row.store_name_en || row.store_name_ar) || row.slug;
}

export function storeDate(value: string, lang: StoreLang, includeTime = false) {
  return new Intl.DateTimeFormat(lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB", {
    dateStyle: "medium", ...(includeTime ? { timeStyle: "short" } : {}), timeZone: "Africa/Cairo",
  }).format(new Date(value));
}

export function dateInputValue(value: string) {
  const parts = new Intl.DateTimeFormat("en", {
    year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Africa/Cairo",
  }).formatToParts(new Date(value));
  return ["year", "month", "day"].map((part) => parts.find((item) => item.type === part)?.value).join("-");
}

/** A date selected in the admin expires at the end of that day in Egypt. */
export function graceDateTimestamp(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date))
    || new Date(date).toISOString().slice(0, 10) !== date) return null;
  const offset = new Intl.DateTimeFormat("en", { timeZone: "Africa/Cairo", timeZoneName: "longOffset" })
    .formatToParts(new Date(`${date}T19:00:00Z`)).find((part) => part.type === "timeZoneName")?.value;
  return `${date}T23:59:59${offset?.replace("GMT", "") || "Z"}`;
}

export function addGraceDays(value: string, days: number) {
  const start = Date.parse(value);
  return new Date((Number.isFinite(start) ? start : Date.now()) + days * 86_400_000).toISOString().slice(0, 10);
}

export function graceDetails(start: string | null, end: string, now: number) {
  const remaining = Date.parse(end) - now;
  const duration = start ? Date.parse(end) - Date.parse(start) : 90 * 86_400_000;
  return {
    expired: remaining <= 0,
    days: Math.ceil(Math.abs(remaining) / 86_400_000),
    percent: Math.max(0, Math.min(100, 100 * remaining / Math.max(duration, 1))),
  };
}

export function selectCurrentId<T extends { id: string; position?: number | null; type: string }>(docs: T[]) {
  // The loader supplies newest first, with ID as a stable tie-breaker.
  const legacy = docs.filter((doc) => doc.type === "national_id" && doc.position !== 1 && doc.position !== 2);
  const current = [1, 2].map((position) => docs.find((doc) => doc.type === "national_id" && doc.position === position));
  return current.map((doc) => doc ?? legacy.shift());
}

/** Excel recognizes the UTF-8 BOM and treats untrusted identifiers as text. */
export function vendorCsv(headers: string[], rows: Array<Array<string | number | null | undefined>>) {
  const cell = (raw: string | number | null | undefined) => {
    let value = String(raw ?? "");
    if (typeof raw === "string" && /^[\s\uFEFF]*[=+\-@\t\r\n]/.test(value)) value = "'" + value;
    return '"' + value.replaceAll('"', '""') + '"';
  };
  return "\uFEFF" + [headers, ...rows].map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n";
}
