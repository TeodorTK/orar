import type { Kind, Offering, Week } from "../api";

export const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export const DAYS_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const DAYS_RO = ["Luni", "Marți", "Miercuri", "Joi", "Vineri", "Sâmbătă", "Duminică"];

export const WEEK_LABEL: Record<Week, string> = { odd: "Odd", even: "Even" };
export const WEEK_RO: Record<Week, string> = { odd: "impar", even: "par" };

interface KindStyle {
  label: string;
  short: string;
  /** card background + left accent */
  card: string;
  /** small pill */
  pill: string;
  dot: string;
}

export const KIND: Record<Kind, KindStyle> = {
  C: {
    label: "Course",
    short: "Curs",
    card: "bg-indigo-50 border-indigo-500 dark:bg-indigo-500/10 dark:border-indigo-400",
    pill: "bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300",
    dot: "bg-indigo-500",
  },
  L: {
    label: "Lab",
    short: "Laborator",
    card: "bg-emerald-50 border-emerald-500 dark:bg-emerald-500/10 dark:border-emerald-400",
    pill: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300",
    dot: "bg-emerald-500",
  },
  P: {
    label: "Project",
    short: "Proiect",
    card: "bg-amber-50 border-amber-500 dark:bg-amber-500/10 dark:border-amber-400",
    pill: "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300",
    dot: "bg-amber-500",
  },
  S: {
    label: "Seminar",
    short: "Seminar",
    card: "bg-sky-50 border-sky-500 dark:bg-sky-500/10 dark:border-sky-400",
    pill: "bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300",
    dot: "bg-sky-500",
  },
  O: {
    label: "Other",
    short: "Altele",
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

/** Parity of the current week counted from the semester start (week 1 = odd / impar). */
export function currentWeek(semesterStart: string | null, now = new Date()): { week: Week; number: number } | null {
  if (!semesterStart) return null;
  const start = new Date(`${semesterStart}T00:00:00`);
  if (Number.isNaN(start.getTime())) return null;
  const monday = (d: Date) => {
    const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
    return x;
  };
  const diff = Math.round((monday(now).getTime() - monday(start).getTime()) / (7 * 86400000));
  if (diff < 0) return null;
  const number = diff + 1;
  return { week: number % 2 === 1 ? "odd" : "even", number };
}

/** 0 = Monday … 6 = Sunday */
export function todayIndex(now = new Date()) {
  return (now.getDay() + 6) % 7;
}

export function cx(...classes: (string | false | null | undefined)[]) {
  return classes.filter(Boolean).join(" ");
}
