import type { Week } from "../api";

/** Calendar dates are handled as "YYYY-MM-DD" strings in Romanian time, never as local Date objects. */
export type ISODate = string;

export const TIMEZONE = "Europe/Bucharest";

const DAY_MS = 86_400_000;
const MONTHS_RO = ["ian", "feb", "mar", "apr", "mai", "iun", "iul", "aug", "sep", "oct", "nov", "dec"];

const ymd = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Today's date in Romania, regardless of the device's timezone. */
export function todayISO(now = new Date()): ISODate {
  return ymd.format(now);
}

const toUTC = (iso: ISODate) => {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
};
const fromUTC = (ms: number): ISODate => new Date(ms).toISOString().slice(0, 10);

export function addDays(iso: ISODate, n: number): ISODate {
  return fromUTC(toUTC(iso) + n * DAY_MS);
}

/** 0 = Monday … 6 = Sunday */
export function weekdayOf(iso: ISODate): number {
  return (new Date(toUTC(iso)).getUTCDay() + 6) % 7;
}

export function mondayOf(iso: ISODate): ISODate {
  return addDays(iso, -weekdayOf(iso));
}

export interface Anchor {
  date: ISODate;
  parity: Week;
}

/** Odd/even (impar/par) parity of the week containing `iso`, counted from a known anchor week. */
export function parityOf(iso: ISODate, anchor: Anchor): Week {
  const weeks = Math.round((toUTC(mondayOf(iso)) - toUTC(mondayOf(anchor.date))) / (7 * DAY_MS));
  if (weeks % 2 === 0) return anchor.parity;
  return anchor.parity === "odd" ? "even" : "odd";
}

/** "12 oct" */
export function formatDayMonth(iso: ISODate): string {
  const [, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS_RO[m - 1]}`;
}

/** "5 – 11 oct 2026", "28 sep – 4 oct 2026", "29 dec 2025 – 4 ian 2026" */
export function formatWeekRange(monday: ISODate): string {
  const sunday = addDays(monday, 6);
  const [y1, m1, d1] = monday.split("-").map(Number);
  const [y2, m2, d2] = sunday.split("-").map(Number);
  if (y1 !== y2) return `${d1} ${MONTHS_RO[m1 - 1]} ${y1} – ${d2} ${MONTHS_RO[m2 - 1]} ${y2}`;
  if (m1 !== m2) return `${d1} ${MONTHS_RO[m1 - 1]} – ${d2} ${MONTHS_RO[m2 - 1]} ${y2}`;
  return `${d1} – ${d2} ${MONTHS_RO[m2 - 1]} ${y2}`;
}

/** Whole weeks between two Mondays (positive = `monday` is in the future). */
export function weeksFrom(monday: ISODate, reference: ISODate): number {
  return Math.round((toUTC(mondayOf(monday)) - toUTC(mondayOf(reference))) / (7 * DAY_MS));
}
