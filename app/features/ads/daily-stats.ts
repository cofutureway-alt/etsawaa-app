export interface AdDay { day: string; views: number; clicks: number }

export function clickRate(views: number, clicks: number): string {
  return views > 0 ? `${((clicks / views) * 100).toFixed(1)}%` : "—";
}

/** Include zero days, ending today or on the campaign's final UTC day. */
export function campaignDays(start: string, end: string, rows: AdDay[], now = new Date()): AdDay[] {
  const first = Date.parse(start.slice(0, 10)), last = Math.min(Date.parse(end.slice(0, 10)), Date.parse(now.toISOString().slice(0, 10)));
  if (!Number.isFinite(first) || !Number.isFinite(last) || last < first) return [];
  const byDay = new Map(rows.map((row) => [row.day, row]));
  const result: AdDay[] = [];
  for (let time = Math.max(first, last - 29 * 86_400_000); time <= last; time += 86_400_000) {
    const day = new Date(time).toISOString().slice(0, 10);
    result.push(byDay.get(day) ?? { day, views: 0, clicks: 0 });
  }
  return result;
}
