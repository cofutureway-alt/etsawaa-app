import { useTranslation } from "react-i18next";
import { UserAvatar } from "~/components/admin/UserAvatar";

export interface StaffBadgeView { id: string | null; name: string; siteName?: string | null; avatar: string | null; at: string | null; action?: string | null }
export interface VendorStaffView { addedBy: StaffBadgeView | null; approvedBy: StaffBadgeView | null; lastAction: StaffBadgeView | null }

const ROLES = [["addedBy", "adminVendors.staff.addedBy"], ["approvedBy", "adminVendors.staff.approvedBy"], ["lastAction", "adminVendors.staff.lastAction"]] as const;

function when(value: string | null, lang: string) {
  if (!value) return "";
  const d = new Date(value.length === 10 ? `${value}T12:00:00Z` : value);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(lang === "ar" ? "ar-EG" : "en-GB", { day: "numeric", month: "short", timeZone: "Africa/Cairo" });
}

/** Compact line for a table row: who added, approved and last acted, as small avatars with names. */
export function StaffTrail({ staff, lang, full = false }: { staff: VendorStaffView | undefined; lang: string; full?: boolean }) {
  const { t } = useTranslation();
  const items = ROLES.filter(([key]) => full || staff?.[key]);
  if (!items.length) return null;
  return (
    <ul className={full ? "grid gap-2 grid-cols-[repeat(auto-fit,minmax(200px,1fr))]" : "flex flex-wrap gap-x-3 gap-y-1"}>
      {items.map(([key, label]) => {
        const b = staff?.[key] ?? null;
        return (
          <li key={key} className={`flex min-w-0 items-center gap-1.5 ${full ? "rounded-lg border border-border bg-surface p-2.5" : ""}`}>
            {b ? <UserAvatar name={b.name} path={b.avatar} size="sm" /> : null}
            <span className="flex min-w-0 flex-col leading-tight">
              <span className="text-[11px] text-text-muted">{t(label)}</span>
              <span className={`${full ? "break-words" : "truncate"} text-xs font-bold text-text`} title={b ? [b.name, b.siteName].filter(Boolean).join(" · ") : ""}>
                {b ? b.name : t("adminVendors.staff.none")}
                {full && b?.at ? <span className="font-normal text-text-muted"> · {when(b.at, lang)}</span> : null}
              </span>
              {b?.siteName ? <span className={`${full ? "break-words" : "truncate"} text-[11px] text-text-muted`}>{t("adminVendors.staff.siteAccount", { name: "" })}<bdi>{b.siteName}</bdi></span> : null}
              {full && key === "addedBy" && b && !b.id ? <span className="text-[11px] text-warning-strong">{t("adminVendors.staff.notLinked")}</span> : null}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
