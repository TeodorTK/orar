import { Plus } from "lucide-react";
import { Fragment, useMemo, useState } from "react";
import type { Meta, TimetableItem, Week } from "../api";
import { cx, DAYS, DAYS_SHORT, shortTime, todayIndex } from "../lib/format";
import { ClassCard } from "./classes";
import type { SlotRef } from "./sheets";

interface Props {
  items: TimetableItem[];
  slots: Meta["slots"];
  week: Week;
  isCurrentWeek: boolean;
  onOpenItem: (item: TimetableItem) => void;
  onOpenSlot: (slot: SlotRef) => void;
}

export function Timetable({ items, slots, week, isCurrentWeek, onOpenItem, onOpenSlot }: Props) {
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

  const today = todayIndex();
  const [day, setDay] = useState(() => (days.includes(today) ? today : 0));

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
                  "border-b border-l border-slate-100 px-3 py-3 text-sm font-semibold dark:border-white/5",
                  isCurrentWeek && d === today && "text-indigo-600 dark:text-indigo-400",
                )}
              >
                {DAYS[d]}
                {isCurrentWeek && d === today && (
                  <span className="ml-2 rounded-full bg-indigo-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                    Today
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
                        isCurrentWeek && d === today && "bg-indigo-50/40 dark:bg-indigo-500/[0.04]",
                      )}
                    >
                      {here.map((i) => (
                        <ClassCard key={`${i.status}-${i.session.id}`} item={i} compact onClick={() => onOpenItem(i)} />
                      ))}
                      {here.every((i) => i.status === "moved") && (
                        <button
                          onClick={() => onOpenSlot({ day: d, start: slot.start, end: slot.end, week })}
                          className={cx(
                            "flex w-full items-center justify-center rounded-xl text-slate-300 opacity-0 transition hover:bg-slate-50 hover:text-indigo-500 focus-visible:opacity-100 group-hover/cell:opacity-100 dark:text-slate-600 dark:hover:bg-white/5",
                            here.length ? "h-8" : "h-full min-h-[4.5rem]",
                          )}
                          aria-label={`Find classes ${DAYS[d]} ${slot.start}`}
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
            return (
              <button
                key={d}
                onClick={() => setDay(d)}
                className={cx(
                  "flex min-w-[3.6rem] flex-1 flex-col items-center rounded-xl px-2 py-2 text-xs font-medium transition",
                  d === day
                    ? "bg-indigo-600 text-white shadow-sm"
                    : "bg-white text-slate-600 ring-1 ring-slate-200 dark:bg-white/5 dark:text-slate-300 dark:ring-white/10",
                )}
              >
                <span className="text-[13px] font-semibold">{DAYS_SHORT[d]}</span>
                <span className={cx("mt-0.5 text-[10px]", d === day ? "text-indigo-100" : "text-slate-400")}>
                  {isCurrentWeek && d === today ? "today" : `${count} class${count === 1 ? "" : "es"}`}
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
                    <ClassCard key={`${i.status}-${i.session.id}`} item={i} onClick={() => onOpenItem(i)} />
                  ))}
                  {free && (
                    <button
                      onClick={() => onOpenSlot({ day, start: slot.start, end: slot.end, week })}
                      className="flex h-10 w-full items-center gap-2 rounded-xl border border-dashed border-slate-200 px-3 text-xs text-slate-400 transition hover:border-indigo-300 hover:text-indigo-500 dark:border-white/10"
                    >
                      <Plus className="size-3.5" /> Free — find a class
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

