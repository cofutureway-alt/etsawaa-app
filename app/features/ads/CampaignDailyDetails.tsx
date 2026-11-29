import { useId } from "react";
import { useFetcher } from "react-router";
import { useTranslation } from "react-i18next";
import { clickRate, type AdDay } from "./daily-stats";

export function DailyChart({ days }: { days: AdDay[] }) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const rtl = i18n.dir() === "rtl";
  const max = Math.max(1, ...days.flatMap((day) => [day.views, day.clicks]));
  const x = (i: number) => 36 + (rtl ? days.length - 1 - i : i) * 288 / Math.max(1, days.length - 1);
  const y = (n: number) => 142 - n / max * 118;
  const points = (kind: "views" | "clicks") => days.map((day, i) => `${x(i)},${y(day[kind])}`).join(" ");
  return <div className="min-w-0 space-y-3">
    <svg viewBox="0 0 360 178" direction="ltr" className="w-full max-w-xl" role="img" aria-labelledby={id}>
      <title id={id}>{t("adStats.chart")}</title>
      <path d="M36 24V142H324" fill="none" className="stroke-border" />
      <text x="30" y="28" textAnchor="end" fontSize="11" className="fill-text-muted">{new Intl.NumberFormat(i18n.language, { notation: "compact" }).format(max)}</text>
      <text x="30" y="146" textAnchor="end" fontSize="11" className="fill-text-muted">0</text>
      <polyline points={points("views")} fill="none" className="stroke-action" strokeWidth="2.5" />
      <polyline points={points("clicks")} fill="none" className="stroke-text" strokeWidth="2.5" strokeDasharray="5 4" />
      {days.map((day, i) => <g key={day.day}>
        <circle cx={x(i)} cy={y(day.views)} r="2.5" className="fill-action" />
        <circle cx={x(i)} cy={y(day.clicks)} r="2.5" className="fill-text" />
      </g>)}
      {days.length ? <>
        <text x="36" y="166" textAnchor="start" fontSize="11" className="fill-text-muted">{(rtl ? days.at(-1) : days[0])?.day.slice(5)}</text>
        <text x="324" y="166" textAnchor="end" fontSize="11" className="fill-text-muted">{(rtl ? days[0] : days.at(-1))?.day.slice(5)}</text>
      </> : null}
    </svg>
    <p className="flex flex-wrap gap-4 text-sm"><span className="text-action">{t("adStats.viewsLegend")}</span><span className="text-text">{t("adStats.clicksLegend")}</span></p>
    <table className="w-full text-start text-sm tabular-nums">
      <caption className="pb-2 text-start font-bold">{t("adStats.dailyTable")}</caption>
      <thead><tr>{["day", "views", "clicks", "ctr"].map((key) => <th key={key} scope="col" className="border-b border-border px-1 py-2 text-start">{t(`adStats.${key}`)}</th>)}</tr></thead>
      <tbody>{days.map((day) => <tr key={day.day}>
        <th scope="row" className="whitespace-nowrap border-b border-border/50 px-1 py-2 text-start font-normal"><time dateTime={day.day} title={day.day} aria-label={day.day}>{day.day.slice(5)}</time></th>
        <td className="border-b border-border/50 px-1 py-2">{day.views}</td><td className="border-b border-border/50 px-1 py-2">{day.clicks}</td>
        <td className="border-b border-border/50 px-1 py-2"><bdi>{clickRate(day.views, day.clicks)}</bdi></td>
      </tr>)}</tbody>
    </table>
  </div>;
}

export function CampaignDailyDetails({ campaign }: { campaign: string }) {
  const { t } = useTranslation();
  const fetcher = useFetcher<{ days: AdDay[]; failed: boolean }>();
  return <details className="min-w-0 text-sm" onToggle={(event) => {
    if (event.currentTarget.open && !fetcher.data && fetcher.state === "idle") void fetcher.load(`/api/ad-stats?id=${encodeURIComponent(campaign)}`);
  }}>
    <summary className="cursor-pointer py-2 font-bold text-action focus-visible:outline-2">{t("adStats.details")}</summary>
    <div className="space-y-3 py-2">
      <p className="text-sm text-text-muted">{t("adStats.explanation")}</p>
      {fetcher.state !== "idle" ? <p role="status">{t("common.loading")}</p> : fetcher.data?.failed ? <p role="alert">{t("admin.err_failed")}</p>
        : fetcher.data?.days.length ? <DailyChart days={fetcher.data.days} /> : <p>{t("adStats.empty")}</p>}
    </div>
  </details>;
}
