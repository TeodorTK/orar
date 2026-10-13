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
  // Curs — green
  C: {
    label: "Curs",
    card: "bg-emerald-50 border-emerald-500 dark:bg-emerald-500/10 dark:border-emerald-400",
    pill: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300",
    dot: "bg-emerald-500 dark:bg-emerald-400",
  },
  // Laborator — purple
  L: {
    label: "Laborator",
    card: "bg-purple-50 border-purple-500 dark:bg-purple-500/10 dark:border-purple-400",
    pill: "bg-purple-100 text-purple-700 dark:bg-purple-500/20 dark:text-purple-300",
    dot: "bg-purple-500 dark:bg-purple-400",
  },
  // Proiect — pink
  P: {
    label: "Proiect",
    card: "bg-pink-50 border-pink-500 dark:bg-pink-500/10 dark:border-pink-400",
    pill: "bg-pink-100 text-pink-700 dark:bg-pink-500/20 dark:text-pink-300",
    dot: "bg-pink-500 dark:bg-pink-400",
  },
  // Seminar — blue
  S: {
    label: "Seminar",
    card: "bg-blue-50 border-blue-500 dark:bg-blue-500/10 dark:border-blue-400",
    pill: "bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300",
    dot: "bg-blue-500 dark:bg-blue-400",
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
