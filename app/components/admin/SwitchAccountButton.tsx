import { useState } from "react";
import { useFetcher } from "react-router";
import { useTranslation } from "react-i18next";
import { Button, Dialog } from "~/components/ui";
import { StoreAvatar, storeInput, storeLink } from "~/components/admin/StoreReviewUI";

const SVG = (
  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 rtl:-scale-x-100">
    <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" /><path d="M10 17l5-5-5-5" /><path d="M15 12H3" />
  </svg>
);

/** Stores that can be entered (the database checks again, with the owner). */
export const canSwitchInto = (status: string) => status === "pending" || status === "active" || status === "suspended";

/** Icon on the merchant → confirmation → the staff member works in that vendor panel. */
export function SwitchAccountButton({ lang, vendorId, name, logo, supabaseUrl }: {
  lang: string; vendorId: string; name: string; logo: string | null; supabaseUrl: string;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const fetcher = useFetcher<{ ok: boolean; reason?: string }>();
  const failed = fetcher.state === "idle" && fetcher.data && !fetcher.data.ok
    ? ["forbidden", "reason_required", "target_not_allowed"].includes(fetcher.data.reason ?? "") ? fetcher.data.reason! : "failed"
    : null;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} title={t("switch.button")} aria-label={`${t("switch.button")}: ${name}`}
        className={`${storeLink} w-10 cursor-pointer !border-action !px-0 !text-action`}>
        {SVG}
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={t("switch.title")}>
        <fetcher.Form method="post" action="/api/account-switch" className="flex flex-col gap-3">
          <input type="hidden" name="intent" value="start" />
          <input type="hidden" name="lang" value={lang} />
          <input type="hidden" name="vendorId" value={vendorId} />
          <div className="flex items-center gap-3">
            <StoreAvatar name={name} path={logo} supabaseUrl={supabaseUrl} />
            <div className="min-w-0">
              <p className="break-words font-black">{name}</p>
              <p className="text-xs text-text-muted">{t("switch.intro")}</p>
            </div>
          </div>
          <div className="rounded-xl bg-surface-tint px-3.5 py-2.5">
            <p className="text-sm font-extrabold">{t("switch.blockedTitle")}</p>
            <ul className="mt-1 list-disc ps-5 text-sm">
              <li>{t("switch.blockedPassword")}</li>
              <li>{t("switch.blockedMoney")}</li>
              <li>{t("switch.blockedSign")}</li>
            </ul>
          </div>
          <p className="text-sm text-text-muted">{t("switch.notice")}</p>
          <label className="grid gap-1 text-sm font-bold">{t("switch.reason")}
            <input name="reason" value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} maxLength={500}
              placeholder={t("switch.reasonHint")} className={storeInput} />
          </label>
          {failed ? <p role="alert" className="text-sm font-bold text-danger">{t(`switch.error.${failed}`)}</p> : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" className="min-h-11" onClick={() => setOpen(false)}>{t("common.cancel")}</Button>
            <Button type="submit" className="min-h-11" disabled={fetcher.state !== "idle" || reason.trim().length < 3}>{t("switch.confirm")}</Button>
          </div>
        </fetcher.Form>
      </Dialog>
    </>
  );
}
