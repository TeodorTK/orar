import type { Kind, Offering, Week } from "../api";

export const DAYS = ["Luni", "Marți", "Miercuri", "Joi", "Vineri", "Sâmbătă", "Duminică"];
export const DAYS_SHORT = ["Lun", "Mar", "Mie", "Joi", "Vin", "Sâm", "Dum"];

/** "impară" / "pară" — agrees with "săptămână" */
export const WEEK_LABEL: Record<Week, string> = { odd: "impară", even: "pară" };
/** "impar" / "par" — as written in the faculty timetable */
export const WEEK_RO: Record<Week, string> = { odd: "impar", even: "par" };

interface KindStyle {
  label: string;
  /** card background + left accent */
  card: string;
  /** small pill */
  pill: string;
  dot: string;
}

export const KIND: Record<Kind, KindStyle> = {
  C: {
    label: "Curs",
    card: "bg-indigo-50 border-indigo-500 dark:bg-indigo-500/10 dark:border-indigo-400",
    pill: "bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300",
    dot: "bg-indigo-500",
  },
  L: {
    label: "Laborator",
    card: "bg-emerald-50 border-emerald-500 dark:bg-emerald-500/10 dark:border-emerald-400",
    pill: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300",
    dot: "bg-emerald-500",
  },
  P: {
    label: "Proiect",
    card: "bg-amber-50 border-amber-500 dark:bg-amber-500/10 dark:border-amber-400",
    pill: "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300",
    dot: "bg-amber-500",
  },
  S: {
    label: "Seminar",
    card: "bg-sky-50 border-sky-500 dark:bg-sky-500/10 dark:border-sky-400",
    pill: "bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300",
    dot: "bg-sky-500",
  },
  O: {
    label: "Altele",
    card: "bg-slate-100 border-slate-400 dark:bg-slate-500/10 dark:border-slate-500",
    pill: "bg-slate-200 text-slate-700 dark:bg-slate-500/20 dark:text-slate-300",
    dot: "bg-slate-400",
  },
};

/** "Boldisor_C_N" → "Boldisor C. N." */
export function formatProfessor(raw: string): string {
  if (!raw) return "";
  const [surname, ...rest] = raw.split("_").filter(Boolean);
  if (!rest.length) return surname;
  const initials = rest.map((p) => (p.length <= 2 ? `${p}.` : p)).join(" ");
  return `${surname} ${initials}`;
}

/** "08:00" → "8:00" */
export const shortTime = (t: string) => t.replace(/^0/, "");

export function timeRange(o: { start: string; end: string }) {
  return `${shortTime(o.start)}–${shortTime(o.end)}`;
}

/** "4LF431 · 4LF432 A" */
export function audienceLabel(o: Offering): string {
  return o.audience.map((a) => (a.subgroups.length === 1 ? `${a.group} ${a.subgroups[0]}` : a.group)).join(" · ");
}

export function lockKey(course: string, kind: string) {
  return `${course}|${kind}`;
}

/** Romanian plural: 1 oră, 2 ore, 20 de ore */
export function plural(n: number, one: string, few: string) {
  if (n === 1) return `1 ${one}`;
  const rest = n % 100;
  return n === 0 || (rest > 0 && rest < 20) ? `${n} ${few}` : `${n} de ${few}`;
}

export function cx(...classes: (string | false | null | undefined)[]) {
  return classes.filter(Boolean).join(" ");
}
