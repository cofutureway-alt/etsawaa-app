import { useEffect, useState } from "react";
import { useFetcher, useLocation } from "react-router";
import { useTranslation } from "react-i18next";
import { ChevronDownIcon } from "~/components/ui/icons";
import { useToast } from "~/components/ui";

const STATE_KEY = "etsawaa:switch-collapsed";
const TAB_KEY = "etsawaa:switch";

/**
 * Floating "you are inside a merchant account" card with the way back.
 * Also reloads other open tabs when a switch starts or ends, so no tab keeps
 * showing the previous account.
 */
export function AccountSwitchWidget({ actingAs, locale }: {
  actingAs: { id: string; name_ar: string; name_en: string } | null;
  locale: "ar" | "en";
}) {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const fetcher = useFetcher();
  const { search } = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const id = actingAs?.id ?? "";

  useEffect(() => { setCollapsed(localStorage.getItem(STATE_KEY) === "1"); }, []);
  useEffect(() => {
    localStorage.setItem(TAB_KEY, id);
    const onStorage = (e: StorageEvent) => { if (e.key === TAB_KEY && e.newValue !== id) window.location.reload(); };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [id]);
  useEffect(() => {
    const flag = new URLSearchParams(search).get("switch");
    if (flag === "blocked") showToast("error", t("switch.blockedAction"));
    if (flag === "ended") showToast("info", t("switch.ended"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  if (!actingAs) return null;
  const store = (locale === "en" ? actingAs.name_en || actingAs.name_ar : actingAs.name_ar || actingAs.name_en) || "";
  const toggle = (value: boolean) => { setCollapsed(value); localStorage.setItem(STATE_KEY, value ? "1" : "0"); };
  const initial = (
    <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-white text-sm font-black text-ink">
      {store.slice(0, 1)}
    </span>
  );
  const place = "fixed end-3 z-[45] bottom-20 lg:bottom-5 print:hidden";

  if (collapsed) {
    return (
      <button type="button" onClick={() => toggle(false)} aria-label={t("switch.expand", { store })}
        className={`${place} flex max-w-[70vw] cursor-pointer items-center gap-2 rounded-full border-2 border-action bg-[#26211f] py-1.5 pe-4 ps-1.5 text-xs font-extrabold text-white shadow-2`}>
        {initial}<span className="truncate">{store}</span>
      </button>
    );
  }
  return (
    <div role="region" aria-label={t("switch.inside")} className={`${place} flex w-[280px] flex-col gap-2.5 rounded-2xl border-2 border-action bg-[#26211f] p-3 text-white shadow-2`}>
      <div className="flex items-center gap-2.5">
        {initial}
        <div className="min-w-0 flex-1">
          <p className="text-2xs font-bold text-white/70">{t("switch.inside")}</p>
          <p className="truncate text-sm font-extrabold">{store}</p>
        </div>
        <button type="button" onClick={() => toggle(true)} aria-label={t("switch.collapse")}
          className="flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-md hover:bg-white/10">
          <ChevronDownIcon />
        </button>
      </div>
      <fetcher.Form method="post" action="/api/account-switch">
        <input type="hidden" name="intent" value="end" />
        <input type="hidden" name="lang" value={locale} />
        <button type="submit" disabled={fetcher.state !== "idle"}
          className="flex min-h-11 w-full cursor-pointer items-center justify-center rounded-xl bg-action px-3 text-sm font-extrabold text-on-action hover:bg-action-hover disabled:opacity-60">
          {t("switch.back")}
        </button>
      </fetcher.Form>
    </div>
  );
}
