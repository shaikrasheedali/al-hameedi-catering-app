/**
 * Timezone-safe helpers for calendar dates stored as `YYYY-MM-DD` strings.
 * All arithmetic happens in UTC on date-only values so results never drift
 * with daylight-saving transitions or server timezone offsets.
 */

export function toDateISO(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function todayISO(now: Date = new Date()): string {
  return toDateISO(now);
}

export function isValidDateISO(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  if (year < 1900 || year > 2999) return false;
  const probe = new Date(Date.UTC(year, month - 1, day));
  return probe.getUTCFullYear() === year && probe.getUTCMonth() === month - 1 && probe.getUTCDate() === day;
}

function dateToUtcMillis(iso: string): number {
  const [year, month, day] = iso.split("-").map(Number);
  return Date.UTC(year, month - 1, day);
}

export function addDaysISO(iso: string, days: number): string {
  const [year, month, day] = iso.split("-").map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const d = String(shifted.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Signed difference in whole days: positive when `toISO` is after `fromISO`. */
export function daysBetweenISO(fromISO: string, toISO: string): number {
  return Math.round((dateToUtcMillis(toISO) - dateToUtcMillis(fromISO)) / 86_400_000);
}

/** Whole days from today (local calendar) until the supplied date. */
export function daysUntil(iso: string, now: Date = new Date()): number {
  return daysBetweenISO(todayISO(now), iso);
}

export function formatLongDate(iso: string, locale = "en-IN"): string {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(date);
}
