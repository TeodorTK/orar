import { AlertTriangle, CalendarDays, ChevronLeft, ChevronRight, FileSpreadsheet, Lock, UserPlus } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, type Timetable as TimetableData, type TimetableItem } from "../api";
import { CreateProfileForm, GroupPicker, UploadCard } from "../components/forms";
import { ClassSheet, SlotSheet, useMandatoryToggle, type SlotRef } from "../components/sheets";
import { Timetable } from "../components/Timetable";
import { Badge, Button, Card, EmptyState, Spinner } from "../components/ui";
import { addDays, formatWeekRange, mondayOf, parityOf, todayISO, weeksFrom } from "../lib/calendar";
import { cx, KIND, plural, WEEK_RO } from "../lib/format";
import { useApp } from "../store";

function relativeWeek(n: number) {
  if (n === 0) return "Săptămâna curentă";
  if (n === 1) return "Săptămâna viitoare";
  if (n === -1) return "Săptămâna trecută";
  return n > 0 ? `Peste ${plural(n, "săptămână", "săptămâni")}` : `Acum ${plural(-n, "săptămână", "săptămâni")}`;
}

export function ScheduleView({ goSettings }: { goSettings: () => void }) {
  const { meta, profile, version, updateProfile, toast } = useApp();
  const today = todayISO();
  const thisMonday = mondayOf(today);
  const [weekStart, setWeekStart] = useState(thisMonday);
  const [data, setData] = useState<TimetableData | null>(null);
  const [loading, setLoading] = useState(false);
  const [openItem, setOpenItem] = useState<TimetableItem | null>(null);
  const [openSlot, setOpenSlot] = useState<SlotRef | null>(null);
  const toggleMandatory = useMandatoryToggle();

  const anchor = meta?.calendar && { date: meta.calendar.anchor_date, parity: meta.calendar.anchor_parity };
  const parity = anchor ? parityOf(weekStart, anchor) : "odd";
  const offset = weeksFrom(weekStart, thisMonday);

  const go = useCallback((delta: number) => setWeekStart((w) => addDays(w, 7 * delta)), []);

  // Keyboard: ← / → change week, T jumps back to the current week.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (openItem || openSlot || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.target instanceof HTMLElement && e.target.closest("input, select, textarea, [contenteditable]")) return;
      if (e.key === "ArrowLeft") go(-1);
      else if (e.key === "ArrowRight") go(1);
      else if (e.key.toLowerCase() === "t") setWeekStart(mondayOf(todayISO()));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, openItem, openSlot]);

  const ready = !!profile?.group_code && !!meta?.schedule;
  useEffect(() => {
    if (!ready || !profile) return;
    let cancelled = false;
    setLoading(true);
    api
      .timetable(profile.id, weekStart)
      .then((t) => !cancelled && setData(t))
      .catch((e) => !cancelled && toast(e instanceof Error ? e.message : "Orarul nu a putut fi încărcat", "error"))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [ready, profile?.id, profile?.group_code, profile?.subgroup, meta?.schedule?.id, weekStart, version, toast]);

  const stats = useMemo(() => {
    const items = data?.items ?? [];
    const active = items.filter((i) => i.status !== "moved");
    return {
      count: active.length,
      swaps: items.filter((i) => i.status === "swap").length,
      extras: items.filter((i) => i.status === "extra").length,
      conflicts: active.filter((i) => i.conflict).length,
      mandatory: active.filter((i) => i.mandatory || i.locked).length,
    };
  }, [data]);

  if (!meta?.schedule) {
    return (
      <Card className="mx-auto max-w-xl p-6">
        <EmptyState icon={FileSpreadsheet} title="Niciun orar încărcat">
          Încarcă orarul facultății în format Excel (IESC) pentru a începe. Orarul este comun pentru toți utilizatorii.
        </EmptyState>
        <UploadCard />
      </Card>
    );
  }

  if (!profile) {
    return (
      <Card className="mx-auto max-w-xl p-6">
        <EmptyState icon={UserPlus} title="Creează-ți profilul">
          Profilul păstrează grupa, subgrupa, materiile blocate și modificările tale. Poți adăuga și profiluri pentru
          colegii care folosesc același dispozitiv.
        </EmptyState>
        <CreateProfileForm />
      </Card>
    );
  }

  if (!profile.group_code || !meta.groups.some((g) => g.code === profile.group_code)) {
    return (
      <Card className="mx-auto max-w-xl p-6">
        <EmptyState icon={CalendarDays} title={profile.group_code ? "Grupa nu a fost găsită" : "Alege-ți grupa"}>
          {profile.group_code
            ? `Grupa „${profile.group_code}” nu există în orarul curent. Alege din nou grupa.`
            : "Alege grupa și subgrupa pentru a-ți vedea orarul."}
        </EmptyState>
        <GroupPicker
          group={null}
          subgroup={null}
          onChange={(g, s) => g && void updateProfile({ group_code: g, subgroup: s })}
        />
      </Card>
    );
  }

  const shown = data && data.calendar.week_start === weekStart ? data : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Orarul meu</h1>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-sm text-slate-500 dark:text-slate-400">
            <Badge tone="indigo">
              {profile.group_code}
              {profile.subgroup ? ` · ${profile.subgroup}` : ""}
            </Badge>
            {shown && (
              <span>
                {plural(stats.count, "oră", "ore")}
                {stats.swaps > 0 && ` · ${plural(stats.swaps, "mutată", "mutate")}`}
                {stats.extras > 0 && ` · ${plural(stats.extras, "suplimentară", "suplimentare")}`}
                {stats.mandatory > 0 && ` · ${plural(stats.mandatory, "obligatorie", "obligatorii")}`}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={() => go(-1)} aria-label="Săptămâna anterioară" title="Săptămâna anterioară (←)">
            <ChevronLeft className="size-4" />
          </Button>
          <div className="min-w-0 flex-1 text-center lg:min-w-[15rem]">
            <div className="text-sm font-semibold tabular-nums">{formatWeekRange(weekStart)}</div>
            <div className="mt-0.5 flex items-center justify-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
              <span>{relativeWeek(offset)}</span>
              <span>·</span>
              <span
                className={cx(
                  "rounded-full px-1.5 py-px font-semibold",
                  parity === "odd"
                    ? "bg-indigo-100 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300"
                    : "bg-teal-100 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300",
                )}
              >
                {WEEK_RO[parity]}
              </span>
            </div>
          </div>
          <Button variant="secondary" onClick={() => go(1)} aria-label="Săptămâna următoare" title="Săptămâna următoare (→)">
            <ChevronRight className="size-4" />
          </Button>
          <Button
            variant={offset === 0 ? "ghost" : "primary"}
            onClick={() => setWeekStart(thisMonday)}
            disabled={offset === 0}
            title="Înapoi la săptămâna curentă (T)"
          >
            Azi
          </Button>
        </div>
      </div>

      {shown && stats.conflicts > 0 && (
        <div className="flex items-start gap-2 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-800 ring-1 ring-rose-200 dark:bg-rose-500/10 dark:text-rose-200 dark:ring-rose-500/30">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          {plural(stats.conflicts, "oră se suprapune", "ore se suprapun")} în această săptămână. Apasă pe una ca să o
          muți sau să o elimini.
        </div>
      )}

      {shown && shown.stale_overrides.length > 0 && (
        <div className="flex flex-col gap-2 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200 sm:flex-row sm:items-center sm:justify-between dark:bg-amber-500/10 dark:text-amber-200 dark:ring-amber-500/30">
          <span className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            {plural(shown.stale_overrides.length, "modificare nu mai corespunde", "modificări nu mai corespund")}{" "}
            orarului curent.
          </span>
          <Button size="sm" onClick={goSettings}>
            Verifică
          </Button>
        </div>
      )}

      {data ? (
        <div className={cx("relative transition-opacity", !shown && "pointer-events-none opacity-50")}>
          <Timetable
            key={data.calendar.week_start}
            items={data.items}
            slots={meta.slots}
            week={data.week}
            weekStart={data.calendar.week_start}
            today={today}
            onOpenItem={setOpenItem}
            onOpenSlot={setOpenSlot}
            onToggleMandatory={(i) => void toggleMandatory(i, !i.mandatory)}
          />
          {loading && (
            <div className="absolute inset-x-0 top-24 flex justify-center">
              <Spinner />
            </div>
          )}
        </div>
      ) : (
        <div className="flex justify-center py-20">
          <Spinner />
        </div>
      )}

      <Legend />

      <ClassSheet item={openItem} weekStart={data?.calendar.week_start} onClose={() => setOpenItem(null)} />
      <SlotSheet slot={openSlot} onClose={() => setOpenSlot(null)} />
    </div>
  );
}

function Legend() {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-1 text-xs text-slate-500 dark:text-slate-400">
      {(["C", "S", "L", "P"] as const).map((k) => (
        <span key={k} className="flex items-center gap-1.5">
          <span className={cx("size-2 rounded-full", KIND[k].dot)} />
          {KIND[k].label}
        </span>
      ))}
      <span className="flex items-center gap-1.5">
        <Lock className="size-3 text-amber-500" /> Prezență obligatorie
      </span>
      <span className="hidden sm:inline">
        · Apasă pe o oră pentru alternative, pe lacătul ei ca s-o faci obligatorie, sau pe un interval liber pentru a
        găsi una. Folosește ← → pentru a schimba săptămâna.
      </span>
    </div>
  );
}
