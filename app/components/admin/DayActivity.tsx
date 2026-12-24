import { Link, useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { UserAvatar } from "~/components/admin/UserAvatar";
import { CalendarIcon, ChevronLeftIcon, ChevronRightIcon, XIcon } from "~/components/ui/icons";
import { addCairoDays, isDay } from "~/lib/cairo-day";

export interface DayActivityData {
  day: string;
  total: number;
  drafts: number;
  unassigned: number;
  staff: Array<{ key: string; name: string; avatar: string | null; count: number }>;
}

const step = "grid size-10 shrink-0 place-items-center rounded-lg border border-border bg-surface text-text hover:border-action hover:text-action";

/**
 * The day filter of the stores and products pages: how many were added on one day and by which employee.
 * It opens on today's numbers without filtering; choosing a day, the total or an employee filters the list.
 */
export function DayActivity({ kind, lang, activity, today, applied, staff, hrefFor, clearHref }: {
  kind: "vendors" | "products";
  lang: string;
  activity: DayActivityData;
  today: string;
  /** the list below is filtered to this day */
  applied: boolean;
  staff: string;
  hrefFor: (day: string, staff: string) => string;
  clearHref: string;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { day } = activity;
  const go = (to: string) => navigate(to, { preventScrollReset: true });
  const label = new Date(`${day}T12:00:00Z`).toLocaleDateString(lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB",
    { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const people = [
    ...activity.staff,
    ...(activity.unassigned ? [{ key: "none", name: t("dayActivity.unassigned"), avatar: null, count: activity.unassigned }] : []),
  ];
  const chip = "flex min-h-11 items-center gap-2 rounded-xl border px-2.5 py-1.5 text-sm";
  const on = "border-ink bg-ink text-white";
  return (
    <section className="flex min-w-0 flex-col gap-3 rounded-2xl border border-border bg-surface p-4" aria-label={t("dayActivity.title")}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-surface-tint text-action"><CalendarIcon className="size-5" aria-hidden="true" /></span>
        <div className="min-w-0 flex-1 basis-48">
          <h2 className="text-base font-extrabold text-text">{t("dayActivity.title")}</h2>
          <p className="text-xs text-text-muted" aria-live="polite">{day === today ? `${t("dayActivity.today")} · ${label}` : label}</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Link to={hrefFor(addCairoDays(day, -1), staff)} preventScrollReset className={step} aria-label={t("dayActivity.prev")} title={t("dayActivity.prev")}>
            <ChevronLeftIcon className="size-4 rtl:rotate-180" />
          </Link>
          <label>
            <span className="sr-only">{t("dayActivity.pick")}</span>
            <input key={day} type="date" defaultValue={day} max={today}
              onChange={(e) => { if (isDay(e.target.value) && e.target.value <= today) go(hrefFor(e.target.value, staff)); }}
              className="h-10 rounded-lg border border-border bg-surface px-2.5 text-sm font-bold text-text focus-visible:outline-2 focus-visible:outline-action" />
          </label>
          {day < today ? <>
            <Link to={hrefFor(addCairoDays(day, 1), staff)} preventScrollReset className={step} aria-label={t("dayActivity.next")} title={t("dayActivity.next")}>
              <ChevronRightIcon className="size-4 rtl:rotate-180" />
            </Link>
            <Link to={hrefFor(today, staff)} preventScrollReset className="inline-flex h-10 items-center rounded-lg border border-border px-3 text-sm font-bold text-text hover:border-action hover:text-action">{t("dayActivity.today")}</Link>
          </> : null}
          {applied ? <Link to={clearHref} preventScrollReset className="inline-flex h-10 items-center gap-1 rounded-lg px-2.5 text-sm font-bold text-text-muted hover:text-text">
            <XIcon className="size-4" aria-hidden="true" />{t("dayActivity.clear")}
          </Link> : null}
        </div>
      </div>
      <ul className="flex flex-wrap gap-2">
        <li>
          <Link to={hrefFor(day, "")} preventScrollReset aria-current={applied && !staff ? "true" : undefined}
            className={`${chip} ${applied && !staff ? on : "border-action/30 bg-surface-tint text-ink hover:border-action"}`}>
            <span className="font-bold">{t(`dayActivity.total.${kind}`)}</span>
            <strong className="num text-lg font-black leading-none">{activity.total}</strong>
            {activity.drafts ? <span className="text-xs opacity-80">{t("dayActivity.drafts", { count: activity.drafts })}</span> : null}
          </Link>
        </li>
        {people.map((p) => {
          const active = applied && staff === p.key;
          const body = <>
            {p.key === "none" ? null : <UserAvatar name={p.name} path={p.avatar} size="sm" />}
            <span className="max-w-[11rem] truncate font-bold"><bdi>{p.name}</bdi></span>
            <strong className="num text-lg font-black leading-none">{p.count}</strong>
          </>;
          return <li key={p.key}>
            {p.count || active
              ? <Link to={active ? hrefFor(day, "") : hrefFor(day, p.key)} preventScrollReset aria-current={active ? "true" : undefined}
                className={`${chip} ${active ? on : "border-border bg-surface text-text hover:border-action"}`}>{body}</Link>
              : <span className={`${chip} border-transparent bg-surface-alt text-text-muted`}>{body}</span>}
          </li>;
        })}
      </ul>
    </section>
  );
}
