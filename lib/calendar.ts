import { dateToLocalInput, localInputToDate, SITE_TIME_ZONE } from "@/lib/banners";

/**
 * Week maths for the coach calendar, in Amman time (the server runs on UTC). Weeks start on
 * Saturday, as the gym's week does (Saturday–Wednesday, Thursday, Friday). Pure functions.
 */

export type DayKey = string; // "2026-12-05", an Amman calendar date

const ymdRe = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The Amman calendar date of an instant. */
export function ammanDay(at: Date): DayKey {
  return dateToLocalInput(at, SITE_TIME_ZONE).slice(0, 10);
}

/** Adds whole days to a calendar date. */
export function addDays(day: DayKey, n: number): DayKey {
  const m = ymdRe.exec(day);
  if (!m) throw new Error(`bad day ${day}`);
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + n)).toISOString().slice(0, 10);
}

/** A "YYYY-MM-DD" that is a real date, else null. */
export function parseDay(v: string | undefined | null): DayKey | null {
  const m = v ? ymdRe.exec(v.trim()) : null;
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]) ? d.toISOString().slice(0, 10) : null;
}

/** The Saturday on or before `day`. */
export function weekStart(day: DayKey): DayKey {
  const m = ymdRe.exec(day)!;
  const dow = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay(); // 0 = Sunday … 6 = Saturday
  return addDays(day, -((dow + 1) % 7));
}

/** The 7 days of the week starting `start`, Saturday first. */
export function weekDays(start: DayKey): DayKey[] {
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

/** Midnight at the start of `day` in Amman, as an instant. */
export function dayStartsAt(day: DayKey): Date {
  return localInputToDate(`${day}T00:00`, SITE_TIME_ZONE)!;
}

/** A date input ("2026-12-05") and a time input ("17:30") in Amman → the instant. */
export function dayTimeToDate(day: string, time: string): Date | null {
  const d = parseDay(day);
  if (!d || !/^\d{2}:\d{2}$/.test(time.trim())) return null;
  return localInputToDate(`${d}T${time.trim()}`, SITE_TIME_ZONE);
}

/** "17:30" for an instant, in Amman. */
export function ammanTime(at: Date): string {
  return dateToLocalInput(at, SITE_TIME_ZONE).slice(11, 16);
}
