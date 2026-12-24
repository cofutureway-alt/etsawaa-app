/** Calendar days in Egypt time (Africa/Cairo, with its summer time), as YYYY-MM-DD. */
const TZ = "Africa/Cairo";

export function cairoToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function addCairoDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + n)).toISOString().slice(0, 10);
}

/** A real calendar day written as YYYY-MM-DD. */
export function isDay(value: string | null | undefined): value is string {
  return /^\d{4}-\d{2}-\d{2}$/.test(value ?? "") && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))
    && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}

/** Minutes Cairo is ahead of UTC at a given instant. */
function offsetMinutes(at: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(at);
  const g = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return Math.round((Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute"), g("second")) - at.getTime()) / 60_000);
}

/** The UTC instant a Cairo calendar day starts. */
export function cairoDayStart(day: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  const midnightUtc = Date.UTC(y!, m! - 1, d!);
  const off = offsetMinutes(new Date(midnightUtc - 2 * 3_600_000));
  return new Date(midnightUtc - off * 60_000);
}

export type AddedRange = "today" | "yesterday" | "7d" | "date";

/** [start, end) ISO instants for an "added" filter, or null when it does not apply. */
export function addedRange(kind: string, day: string, now: Date = new Date()): { from: string; to: string } | null {
  const today = cairoToday(now);
  const span = (first: string, last: string) => ({ from: cairoDayStart(first).toISOString(), to: cairoDayStart(addCairoDays(last, 1)).toISOString() });
  if (kind === "today") return span(today, today);
  if (kind === "yesterday") { const y = addCairoDays(today, -1); return span(y, y); }
  if (kind === "7d") return span(addCairoDays(today, -6), today);
  if (kind === "date" && /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(`${day}T00:00:00Z`))) return span(day, day);
  return null;
}
