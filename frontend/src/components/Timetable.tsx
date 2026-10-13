import { Plus } from "lucide-react";
import { Fragment, useMemo, useState } from "react";
import type { Meta, TimetableItem, Week } from "../api";
import { addDays, formatDayMonth, type ISODate } from "../lib/calendar";
import { cx, DAYS, DAYS_SHORT, plural, shortTime } from "../lib/format";
import { ClassCard } from "./classes";
import type { SlotRef } from "./sheets";

const MAX_DOTS = 5;

/** One dot per class that day, in time order. Mandatory classes are flagged; when a day has
 *  more classes than dots, mandatory ones are kept first so they never get hidden. */
function dayDots(items: TimetableItem[], day: number): { mandatory: boolean }[] {
  const active = items
    .filter((i) => i.session.day === day && i.status !== "moved")
    .sort((a, b) => a.session.start.localeCompare(b.session.start))
    .map((i, order) => ({ order, mandatory: !!(i.mandatory || i.locked) }));
  if (active.length <= MAX_DOTS) return active;
  const kept = [...active.filter((d) => d.mandatory), ...active.filter((d) => !d.mandatory)].slice(0, MAX_DOTS);
  return kept.sort((a, b) => a.order - b.order);
}

interface Props {
  items: TimetableItem[];
  slots: Meta["slots"];
  week: Week;
  /** Monday of the displayed calendar week */
  weekStart: ISODate;
  /** Today's date in Romania */
  today: ISODate;
  onOpenItem: (item: TimetableItem) => void;
  onOpenSlot: (slot: SlotRef) => void;
  onToggleMandatory?: (item: TimetableItem) => void;
}

export function Timetable({ items, slots, week, weekStart, today, onOpenItem, onOpenSlot, onToggleMandatory }: Props) {
  const days = useMemo(() => {
    const base = [0, 1, 2, 3, 4];
    for (const i of items) if (!base.includes(i.session.day)) base.push(i.session.day);
    return base.sort();
  }, [items]);

  const cells = useMemo(() => {
    const map = new Map<string, TimetableItem[]>();
    for (const i of items) {
      const k = `${i.session.day}|${i.session.start}`;
      map.set(k, [...(map.get(k) ?? []), i]);
    }
    return map;
  }, [items]);

  const dateOf = (d: number) => addDays(weekStart, d);
  const isToday = (d: number) => dateOf(d) === today;
  const todayIdx = days.find(isToday);
  const [day, setDay] = useState(todayIdx ?? 0);

  const openSlot = (d: number, slot: Meta["slots"][number]) =>
    onOpenSlot({ day: d, start: slot.start, end: slot.end, week, date: dateOf(d) });

  return (
    <>
      {/* Desktop / tablet: full week grid */}
      <div className="hidden md:block">
        <div className="overflow-x-auto rounded-2xl bg-white ring-1 ring-slate-200/80 dark:bg-white/[0.02] dark:ring-white/10">
          <div
            className="grid min-w-[760px]"
            style={{ gridTemplateColumns: `4.5rem repeat(${days.length}, minmax(0, 1fr))` }}
          >
            <div className="sticky left-0 border-b border-slate-100 dark:border-white/5" />
            {days.map((d) => (
              <div
                key={d}
                className={cx(
                  "flex items-baseline gap-2 border-b border-l border-slate-100 px-3 py-2.5 dark:border-white/5",
                  isToday(d) && "text-indigo-600 dark:text-indigo-400",
                )}
                title={`${DAYS[d]}, ${formatDayMonth(dateOf(d))}`}
              >
                <span className="text-base font-semibold tabular-nums">{formatDayMonth(dateOf(d))}</span>
                <span
                  className={cx(
                    "text-xs font-medium",
                    isToday(d) ? "text-indigo-500 dark:text-indigo-400" : "text-slate-400 dark:text-slate-500",
                  )}
                >
                  {DAYS_SHORT[d]}
                </span>
                {isToday(d) && (
                  <span className="ml-auto rounded-full bg-indigo-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                    Azi
                  </span>
                )}
              </div>
            ))}
            {slots.map((slot) => (
              <Fragment key={slot.start}>
                <div className="border-t border-slate-100 px-3 py-3 text-right text-xs font-medium tabular-nums text-slate-400 dark:border-white/5">
                  {shortTime(slot.start)}
                  <div className="text-[10px] text-slate-300 dark:text-slate-600">{shortTime(slot.end)}</div>
                </div>
                {days.map((d) => {
                  const here = cells.get(`${d}|${slot.start}`) ?? [];
                  return (
                    <div
                      key={d}
                      className={cx(
                        "group/cell min-h-[5.5rem] space-y-1.5 border-t border-l border-slate-100 p-1.5 dark:border-white/5",
                        isToday(d) && "bg-indigo-50/40 dark:bg-indigo-500/[0.04]",
                      )}
                    >
                      {here.map((i) => (
                        <ClassCard key={`${i.status}-${i.session.id}`} item={i} compact onClick={() => onOpenItem(i)} onToggleMandatory={onToggleMandatory} />
                      ))}
                      {here.every((i) => i.status === "moved") && (
                        <button
                          onClick={() => openSlot(d, slot)}
                          className={cx(
                            "flex w-full items-center justify-center rounded-xl text-slate-300 opacity-0 transition hover:bg-slate-50 hover:text-indigo-500 focus-visible:opacity-100 group-hover/cell:opacity-100 dark:text-slate-600 dark:hover:bg-white/5",
                            here.length ? "h-8" : "h-full min-h-[4.5rem]",
                          )}
                          aria-label={`Caută ore ${DAYS[d]} ${formatDayMonth(dateOf(d))}, ${shortTime(slot.start)}`}
                        >
                          <Plus className="size-5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </Fragment>
            ))}
          </div>
        </div>
      </div>

      {/* Phone: one day at a time */}
      <div className="md:hidden">
        <div className="no-scrollbar -mx-4 mb-3 flex gap-1.5 overflow-x-auto px-4">
          {days.map((d) => {
            const count = items.filter((i) => i.session.day === d && i.status !== "moved").length;
            const dots = dayDots(items, d);
            const mandatoryCount = items.filter(
              (i) => i.session.day === d && i.status !== "moved" && (i.mandatory || i.locked),
            ).length;
            return (
              <button
                key={d}
                onClick={() => setDay(d)}
                aria-pressed={d === day}
                aria-label={`${DAYS[d]}, ${formatDayMonth(dateOf(d))}, ${plural(count, "oră", "ore")}${
                  mandatoryCount ? `, ${plural(mandatoryCount, "obligatorie", "obligatorii")}` : ""
                }`}
                className={cx(
                  "relative flex min-w-[3.6rem] flex-1 flex-col items-center rounded-xl px-1.5 py-2 transition",
                  d === day
                    ? "bg-indigo-600 text-white shadow-sm"
                    : "bg-white text-slate-700 ring-1 ring-slate-200 dark:bg-white/5 dark:text-slate-200 dark:ring-white/10",
                  isToday(d) && d !== day && "ring-2 ring-indigo-400 dark:ring-indigo-500",
                )}
              >
                <span className={cx("text-[10px] font-medium uppercase", d === day ? "text-indigo-100" : "text-slate-400")}>
                  {isToday(d) ? "Azi" : DAYS_SHORT[d]}
                </span>
                <span className="text-[13px] font-semibold tabular-nums">{formatDayMonth(dateOf(d))}</span>
                <span className="mt-1 flex h-1.5 items-center gap-0.5" aria-hidden>
                  {dots.map((dot, k) => (
                    <span
                      key={k}
                      className={cx(
                        "rounded-full",
                        dot.mandatory ? "size-1.5" : "size-1",
                        dot.mandatory
                          ? d === day
                            ? "bg-amber-300"
                            : "bg-amber-500 dark:bg-amber-400"
                          : d === day
                            ? "bg-indigo-200"
                            : "bg-slate-300 dark:bg-slate-600",
                      )}
                    />
                  ))}
                </span>
              </button>
            );
          })}
        </div>
        <div className="space-y-2">
          {slots.map((slot) => {
            const here = cells.get(`${day}|${slot.start}`) ?? [];
            const free = here.every((i) => i.status === "moved");
            return (
              <div key={slot.start} className="flex gap-3">
                <div className="w-11 shrink-0 pt-2.5 text-right text-xs font-medium tabular-nums text-slate-400">
                  {shortTime(slot.start)}
                </div>
                <div className="min-w-0 flex-1 space-y-1.5">
                  {here.map((i) => (
                    <ClassCard key={`${i.status}-${i.session.id}`} item={i} onClick={() => onOpenItem(i)} onToggleMandatory={onToggleMandatory} />
                  ))}
                  {free && (
                    <button
                      onClick={() => openSlot(day, slot)}
                      className="flex h-10 w-full items-center gap-2 rounded-xl border border-dashed border-slate-200 px-3 text-xs text-slate-400 transition hover:border-indigo-300 hover:text-indigo-500 dark:border-white/10"
                    >
                      <Plus className="size-3.5" /> Liber — caută o oră
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}
