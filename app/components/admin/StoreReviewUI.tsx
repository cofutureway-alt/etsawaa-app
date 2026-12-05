import { useEffect, useState } from "react";
import { Link, useFetcher } from "react-router";
import { useTranslation } from "react-i18next";
import { Badge, Button, Dialog } from "~/components/ui";
import { MailIcon, MessageCircleIcon } from "~/components/ui/icons";
import { MediaImage } from "~/features/media/components/media-ui";
import { REMINDER_CHANNELS, graceDetails, storeDate, type StoreLang, type StoreStage } from "~/features/admin/vendor-stores";
import type { StoreActionResult } from "~/features/admin/vendor-stores.server";

export const storeCard = "min-w-0 rounded-2xl border border-border bg-surface p-4 sm:p-5";
export const storeLink = "inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-sm font-bold text-text hover:border-action hover:text-action";
export const storePrimary = "inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-action px-3 py-1.5 text-sm font-bold text-on-action hover:bg-action-hover";
export const storeInput = "min-h-10 min-w-0 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-text focus-visible:outline-2 focus-visible:outline-action";

export function StoreAvatar({ name, path, supabaseUrl, large = false }: {
  name: string; path: string | null; supabaseUrl: string; large?: boolean;
}) {
  const size = large ? 72 : 42;
  return <span className={`grid shrink-0 place-items-center overflow-hidden rounded-xl bg-action text-lg font-black text-on-action ${large ? "size-[72px] text-3xl" : "size-[42px]"}`}>
    {path ? <MediaImage path={path} alt="" width={size} height={size} supabaseUrl={supabaseUrl} className="size-full object-cover" />
      : <span aria-hidden="true">{Array.from(name.trim())[0]?.toUpperCase()}</span>}
  </span>;
}

export function StageBadge({ stage, salesPaused = false }: { stage: StoreStage; salesPaused?: boolean }) {
  const { t } = useTranslation();
  const tones = { review: "warning", active: "success", draft: "neutral", rejected: "danger", declined: "danger", suspended: "neutral" } as const;
  return <Badge tone={salesPaused ? "warning" : tones[stage]} className={stage === "suspended" ? "border-transparent! bg-ink! text-white!" : ""}>
    {t(salesPaused ? "stores.stage.salesPaused" : `stores.stage.${stage}`)}
  </Badge>;
}

export function ProductNote({ drafts, pending }: { drafts: number; pending: number }) {
  const { t } = useTranslation();
  return <span className="block text-xs text-text-muted">{t("stores.draftCount", { count: drafts })} · {t("stores.pendingCount", { count: pending })}</span>;
}

export function GraceMeter({ start, end, now, lang }: { start: string | null; end: string; now: number; lang: StoreLang }) {
  const { t } = useTranslation();
  const { expired, percent, days } = graceDetails(start, end, now);
  return <div className={`flex min-w-0 flex-col gap-1 text-xs ${expired ? "text-danger" : "text-warning-strong"}`}>
    <span>{t(expired ? "stores.expiredDate" : "stores.deadline", { date: storeDate(end, lang) })} · {t(expired ? "stores.daysPast" : "stores.daysLeft", { count: days })}</span>
    <div aria-hidden="true" className={`h-1.5 w-full max-w-52 overflow-hidden rounded-full ${expired ? "bg-danger-soft" : "bg-warning-soft"}`}>
      <div className={`h-full rounded-full ${expired ? "bg-danger" : "bg-warning"}`} style={{ width: expired ? "100%" : `${percent}%` }} />
    </div>
  </div>;
}

export function ResultMessage({ result, mode }: { result?: StoreActionResult; mode?: "reminder" | "bulk" }) {
  const { t } = useTranslation();
  if (!result) return null;
  const label = mode && result.changed !== undefined
    ? t(`stores.${mode}.result`, { changed: result.changed, failed: result.failed ?? 0 })
    : result.ok ? t("ve.saved") : t(`stores.error.${result.error}`, { defaultValue: t("errors.generic") });
  return <p role={result.ok ? "status" : "alert"} className={`text-sm font-bold ${result.ok ? "text-success-strong" : "text-danger"}`}>{label}</p>;
}

export function ReminderButtons({ vendorIds, title }: { vendorIds: readonly string[]; title?: string }) {
  const { t } = useTranslation();
  const fetcher = useFetcher<StoreActionResult>();
  return <div className="flex min-w-0 flex-col gap-2">
    {title ? <strong className="text-sm">{title}</strong> : null}
    <fetcher.Form method="post" className="flex flex-wrap gap-2">
      <input type="hidden" name="intent" value="remind" />
      {vendorIds.map((id) => <input key={id} type="hidden" name="vendorIds" value={id} />)}
      {REMINDER_CHANNELS.map((channel) => <Button key={channel} type="submit" name="channel" value={channel} size="sm"
        variant="outline" className="min-h-10" disabled={fetcher.state !== "idle"}>
        {channel === "email" ? <MailIcon /> : <MessageCircleIcon />}{t(`stores.${channel}`)}
      </Button>)}
    </fetcher.Form>
    <ResultMessage result={fetcher.state === "idle" ? fetcher.data : undefined} mode="reminder" />
  </div>;
}

type SensitiveIntent = "ban" | "unban" | "hide" | "unhide" | "penalty";

export function SensitiveStoreActions({ id, name, suspended, hidden, canSuspend, canPenalty }: {
  id: string; name: string; suspended: boolean; hidden: boolean; canSuspend: boolean; canPenalty: boolean;
}) {
  const { t } = useTranslation();
  const fetcher = useFetcher<StoreActionResult>();
  const [target, setTarget] = useState<SensitiveIntent | null>(null);
  const [previous, setPrevious] = useState<StoreActionResult | undefined>();
  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data !== previous && fetcher.data?.ok) setTarget(null);
  }, [fetcher.state, fetcher.data, previous]);
  const choices: SensitiveIntent[] = [
    ...(canSuspend ? [hidden ? "unhide" as const : "hide" as const] : []),
    ...(canPenalty ? ["penalty" as const] : []),
    ...(canSuspend ? [suspended ? "unban" as const : "ban" as const] : []),
  ];
  return <div className="flex flex-wrap gap-2">
    {choices.map((intent) => <Button key={intent} size="sm" variant="outline" className="min-h-10"
      onClick={() => { setPrevious(fetcher.data); setTarget(intent); }}>{t(`adminVendors.${intent}`)}</Button>)}
    <Dialog open={Boolean(target)} onClose={() => setTarget(null)} title={target ? t(`adminVendors.${target}`) : ""}>
      {target ? <fetcher.Form key={target} method="post" className="flex flex-col gap-3">
        <input type="hidden" name="vendorId" value={id} />
        <input type="hidden" name="intent" value={target} />
        <strong className="break-words">{name}</strong>
        {target === "ban" ? <p className="text-sm">{t("adminVendors.banNote", { name })}</p> : null}
        {target === "hide" ? <p className="text-sm">{t("adminVendors.hideNote")}</p> : null}
        {target === "penalty" ? <label className="grid gap-1 text-sm font-bold">{t("adminVendors.penaltyAmount")}
          <input name="amount_egp" type="number" min="0.01" step="0.01" required className={storeInput} />
        </label> : null}
        <label className="grid gap-1 text-sm font-bold">{t("adminProducts.reason")}
          <textarea name="reason" rows={3} required minLength={3} maxLength={2000} className={storeInput} />
        </label>
        <ResultMessage result={fetcher.data !== previous ? fetcher.data : undefined} />
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={() => setTarget(null)}>{t("common.cancel")}</Button>
          <Button type="submit" loading={fetcher.state !== "idle"}>{t(`adminVendors.${target}`)}</Button>
        </div>
      </fetcher.Form> : null}
    </Dialog>
    {!target && fetcher.data?.ok ? <ResultMessage result={fetcher.data} /> : null}
  </div>;
}

export function StoreManagementLinks({ lang, id, ownerId, edit, users }: {
  lang: StoreLang; id: string; ownerId?: string | null; edit: boolean; users: boolean;
}) {
  const { t } = useTranslation();
  return <>
    {edit ? <Link className={storeLink} to={`/${lang}/admin/vendors/${id}/edit`}>{t("adminVendors.edit")}</Link> : null}
    {users && ownerId ? <Link className={storeLink} to={`/${lang}/admin/users/${ownerId}?tab=verification`}>{t("adminVendors.openProfile")}</Link> : null}
  </>;
}
