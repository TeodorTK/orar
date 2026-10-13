import { ArrowRightLeft, Lock, LockOpen, Plus, SearchX, Undo2 } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { api, ApiError, type AnnotatedOffering, type TimetableItem, type Week } from "../api";
import { addDays, formatDayMonth, type ISODate } from "../lib/calendar";
import { audienceLabel, DAYS, DAYS_SHORT, KIND, lockKey, plural, shortTime, timeRange, WEEK_LABEL } from "../lib/format";
import { useApp } from "../store";
import { OfferingMeta, OfferingRow, StatusBadges } from "./classes";
import { Badge, Button, KindPill, Segmented, Sheet, Spinner, Switch } from "./ui";

type OverrideBody = { action: "swap" | "extra"; target_id: number; source_id?: number; both_weeks?: boolean };

/** Create an override; on a slot overlap, ask the student and retry with `force`. */
export function useOverrideAction() {
  const { profile, toast, bump } = useApp();
  return useCallback(
    async (body: OverrideBody, success: string): Promise<boolean> => {
      if (!profile) return false;
      try {
        try {
          await api.addOverride(profile.id, body);
        } catch (e) {
          if (!(e instanceof ApiError && e.code === "conflict")) throw e;
          if (!window.confirm(e.message)) return false;
          await api.addOverride(profile.id, { ...body, force: true });
        }
        toast(success);
        bump();
        return true;
      } catch (e) {
        toast(e instanceof Error ? e.message : "A apărut o eroare", "error");
        return false;
      }
    },
    [profile, toast, bump],
  );
}

/** Mark / unmark one of the student's own activities as "prezență obligatorie". */
export function useMandatoryToggle() {
  const { profile, refreshProfiles, toast, bump } = useApp();
  return useCallback(
    async (item: TimetableItem, on: boolean): Promise<boolean> => {
      if (!profile) return false;
      const s = item.session;
      const label = `${s.course} (${KIND[s.kind].label.toLowerCase()})`;
      try {
        const p = on
          ? await api.markMandatory(profile.id, s.id)
          : await api.unmarkMandatory(profile.id, { session_id: s.id });
        await refreshProfiles();
        bump();
        toast(on ? `${label} are acum prezență obligatorie` : `${label} nu mai are prezență obligatorie`);
        if (p.cleared_overrides)
          toast(
            `Au fost eliminate ${plural(p.cleared_overrides, "modificare", "modificări")} care intrau în conflict cu ea`,
            "info",
          );
        return true;
      } catch (e) {
        toast(e instanceof Error ? e.message : "Modificarea nu a putut fi salvată", "error");
        return false;
      }
    },
    [profile, refreshProfiles, toast, bump],
  );
}

function useRemoveOverride() {
  const { profile, toast, bump } = useApp();
  return useCallback(
    async (overrideId: number, message: string) => {
      if (!profile) return;
      try {
        await api.removeOverride(profile.id, overrideId);
        toast(message);
        bump();
      } catch (e) {
        toast(e instanceof Error ? e.message : "Nu s-a putut anula", "error");
      }
    },
    [profile, toast, bump],
  );
}

function InfoBox({ children, tone = "slate" }: { children: ReactNode; tone?: "slate" | "violet" | "amber" }) {
  const tones = {
    slate: "bg-slate-50 text-slate-600 ring-slate-200 dark:bg-white/[0.03] dark:text-slate-300 dark:ring-white/10",
    violet: "bg-violet-50 text-violet-800 ring-violet-200 dark:bg-violet-500/10 dark:text-violet-200 dark:ring-violet-500/30",
    amber: "bg-amber-50 text-amber-900 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-200 dark:ring-amber-500/30",
  };
  return <div className={`rounded-xl p-3 text-sm ring-1 ${tones[tone]}`}>{children}</div>;
}

/** The "Prezență obligatorie" switch, shared by own, moved-in and added classes. */
function MandatorySwitch({
  on,
  busy,
  onChange,
  label,
  description,
  children,
}: {
  on: boolean;
  busy: boolean;
  onChange: (on: boolean) => void;
  label: string;
  description: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div
      className={
        on
          ? "rounded-xl bg-amber-50 p-3 ring-2 ring-amber-300 dark:bg-amber-500/10 dark:ring-amber-500/40"
          : "rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200 dark:bg-white/[0.03] dark:ring-white/10"
      }
    >
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-start gap-2.5">
          {on ? (
            <Lock className="mt-0.5 size-4 shrink-0 text-amber-500" />
          ) : (
            <LockOpen className="mt-0.5 size-4 shrink-0 text-slate-400" />
          )}
          <div>
            <div className="text-sm font-medium">Prezență obligatorie</div>
            <div className="text-xs text-slate-500 dark:text-slate-400">{description}</div>
          </div>
        </div>
        <Switch checked={on} onChange={onChange} disabled={busy} label={label} />
      </div>
      {children}
    </div>
  );
}

/** "Marți, 13 oct · 12:00–14:00 · săptămână impară" */
function whenLabel(day: number, start: string, end: string, week: Week, date?: ISODate) {
  const d = date ? `${DAYS[day]}, ${formatDayMonth(date)}` : DAYS[day];
  return `${d} · ${shortTime(start)}–${shortTime(end)} · săptămână ${WEEK_LABEL[week]}`;
}

export function ClassSheet({
  item,
  weekStart,
  onClose,
}: {
  item: TimetableItem | null;
  /** Monday of the displayed week, to show the class's actual date */
  weekStart?: ISODate;
  onClose: () => void;
}) {
  const { profile, updateProfile } = useApp();
  const addOverride = useOverrideAction();
  const removeOverride = useRemoveOverride();
  const [alts, setAlts] = useState<AnnotatedOffering[] | null>(null);
  const [scope, setScope] = useState<"same" | "all">("same");
  const [bothWeeks, setBothWeeks] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  const toggleMandatory = useMandatoryToggle();
  const [mandatory, setMandatory] = useState(false);

  const s = item?.session;
  const isNative = item?.status === "native";
  const locked = !!s && !!profile?.locked.includes(lockKey(s.course, s.kind));

  useEffect(() => setMandatory(!!item?.mandatory), [item]);

  useEffect(() => {
    setAlts(null);
    setScope("same");
    if (!profile || !s || !isNative || locked || mandatory) return;
    let cancelled = false;
    api
      .alternatives(profile.id, s.id)
      .then((r) => !cancelled && setAlts(r.alternatives))
      .catch(() => !cancelled && setAlts([]));
    return () => {
      cancelled = true;
    };
  }, [profile, s, isNative, locked, mandatory]);

  if (!item || !s) return <Sheet open={false} onClose={onClose} title="">{null}</Sheet>;

  const kindLower = KIND[s.kind].label.toLowerCase();

  const toggleLock = () => {
    if (!profile) return;
    const key = lockKey(s.course, s.kind);
    const next = locked ? profile.locked.filter((k) => k !== key) : [...profile.locked, key];
    void updateProfile({ locked: next });
  };

  const setMandatoryOn = async (on: boolean) => {
    setBusy("mandatory");
    if (await toggleMandatory(item, on)) setMandatory(on);
    setBusy(null);
  };

  const run = async (id: string, fn: () => Promise<boolean | void>) => {
    setBusy(id);
    const ok = await fn();
    setBusy(null);
    if (ok !== false) onClose();
  };

  const visible = (alts ?? []).filter((a) => scope === "all" || a.week === s.week);
  const otherWeekCount = (alts ?? []).filter((a) => a.week !== s.week).length;

  return (
    <Sheet
      open
      onClose={onClose}
      title={
        <span className="flex flex-wrap items-center gap-2">
          {s.course} <KindPill kind={s.kind} />
        </span>
      }
      subtitle={whenLabel(s.day, s.start, s.end, s.week, weekStart && addDays(weekStart, s.day))}
    >
      <div className="space-y-4">
        <div>
          <div className="flex flex-wrap gap-1.5">
            <StatusBadges item={item} />
          </div>
          <OfferingMeta o={s} showDay={false} />
        </div>

        {item.status === "moved" && item.moved_to && item.override_id && (
          <InfoBox tone="violet">
            <p>
              Participi la această oră cu <b>{audienceLabel(item.moved_to)}</b>, {DAYS[item.moved_to.day].toLowerCase()}{" "}
              {timeRange(item.moved_to)} (săptămână {WEEK_LABEL[item.moved_to.week]}).
            </p>
            {item.swap_mandatory ? (
              <p className="mt-2 flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-300">
                <Lock className="size-3.5 shrink-0" />
                Schimbul are prezență obligatorie și este fixat. Deschide ora mutată și dezactivează marcajul ca să-l
                poți anula.
              </p>
            ) : (
              <>
                <Button
                  size="sm"
                  className="mt-2"
                  loading={busy === "undo"}
                  onClick={() => run("undo", () => removeOverride(item.override_id!, "Schimbul a fost anulat"))}
                >
                  <Undo2 className="size-3.5" /> Anulează schimbul
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="mt-2 ml-1"
                  loading={busy === "mandatory"}
                  onClick={() =>
                    window.confirm("Activitatea va reveni la grupa ta și schimbul va fi anulat. Continui?") &&
                    run("mandatory", () => toggleMandatory(item, true))
                  }
                >
                  <Lock className="size-3.5" /> Fă-o obligatorie
                </Button>
              </>
            )}
          </InfoBox>
        )}

        {(item.status === "swap" || item.status === "extra") && item.override_id && (
          <MandatorySwitch
            on={mandatory}
            busy={busy === "mandatory"}
            onChange={(v) => void setMandatoryOn(v)}
            label={`Prezență obligatorie pentru ${s.course} (${kindLower}) cu ${audienceLabel(s)}`}
            description={
              item.status === "swap"
                ? "Fixează acest schimb: ora rămâne la noua grupă, schimbul nu poate fi anulat din greșeală, iar nicio altă oră nu poate fi adăugată peste ea."
                : "Fixează această oră suplimentară: nu poate fi eliminată din greșeală, iar nicio altă oră nu poate fi adăugată peste ea."
            }
          />
        )}

        {(item.status === "swap" || item.status === "extra") && item.override_id && (
          <InfoBox tone="violet">
            <p>
              {item.status === "swap" && item.replaces ? (
                <>
                  Preluată de la <b>{audienceLabel(s)}</b>. Înlocuiește ora ta de{" "}
                  {DAYS[item.replaces.day].toLowerCase()}, {timeRange(item.replaces)}.
                </>
              ) : (
                <>
                  Oră suplimentară cu <b>{audienceLabel(s)}</b>.
                </>
              )}
            </p>
            {mandatory ? (
              <p className="mt-2 flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-300">
                <Lock className="size-3.5 shrink-0" />
                {item.status === "swap" ? "Schimbul este fixat" : "Ora este fixată"} — dezactivează prezența obligatorie
                ca să o poți anula.
              </p>
            ) : (
              <Button
                size="sm"
                className="mt-2"
                loading={busy === "undo"}
                onClick={() =>
                  run("undo", () =>
                    removeOverride(
                      item.override_id!,
                      item.status === "swap" ? "Schimbul a fost anulat" : "Ora suplimentară a fost eliminată",
                    ),
                  )
                }
              >
                <Undo2 className="size-3.5" /> {item.status === "swap" ? "Anulează schimbul" : "Elimină din orarul meu"}
              </Button>
            )}
          </InfoBox>
        )}

        {isNative && (
          <>
            <MandatorySwitch
              on={mandatory}
              busy={busy === "mandatory"}
              onChange={(v) => void setMandatoryOn(v)}
              label={`Prezență obligatorie pentru ${s.course} (${kindLower})`}
              description="Doar această activitate: rămâne la grupa ta, nu poate fi mutată, iar nicio altă oră nu poate fi adăugată peste ea."
            >
              <div className="mt-3 flex items-center justify-between gap-4 border-t border-slate-200/70 pt-3 dark:border-white/10">
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-medium text-slate-700 dark:text-slate-300">
                    Pentru toate orele de {kindLower} {s.course}
                  </span>{" "}
                  — blochează și preluarea lor de la alte grupe.
                </div>
                <Switch checked={locked} onChange={toggleLock} label={`Blochează toate orele de ${kindLower} ${s.course}`} />
              </div>
            </MandatorySwitch>

            {!locked && !mandatory && (
              <section>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">Aceeași activitate la alte grupe</h3>
                  {otherWeekCount > 0 && (
                    <Segmented
                      label="Filtru săptămână"
                      value={scope}
                      onChange={setScope}
                      options={[
                        { value: "same", label: `Săpt. ${WEEK_LABEL[s.week]}` },
                        { value: "all", label: "Ambele" },
                      ]}
                      className="text-xs"
                    />
                  )}
                </div>
                {s.every_week && (
                  <label className="mb-3 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <input
                      type="checkbox"
                      checked={bothWeeks}
                      onChange={(e) => setBothWeeks(e.target.checked)}
                      className="size-4 rounded accent-indigo-600"
                    />
                    Aplică în ambele săptămâni (pară și impară), când e posibil
                  </label>
                )}
                {alts === null ? (
                  <div className="flex justify-center py-6">
                    <Spinner />
                  </div>
                ) : visible.length === 0 ? (
                  <p className="rounded-xl bg-slate-50 p-4 text-center text-sm text-slate-500 dark:bg-white/[0.03] dark:text-slate-400">
                    {alts.length
                      ? "Nicio alternativă în această săptămână — încearcă „Ambele”."
                      : "Nicio altă grupă nu are această activitate."}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {visible.map((a) => (
                      <OfferingRow
                        key={a.id}
                        o={a}
                        actions={
                          a.added_override_id ? (
                            <Badge tone="violet">Deja adăugată</Badge>
                          ) : (
                            <>
                              <Button
                                size="sm"
                                variant="ghost"
                                loading={busy === `x${a.id}`}
                                onClick={() =>
                                  run(`x${a.id}`, () =>
                                    addOverride(
                                      { action: "extra", target_id: a.id, both_weeks: bothWeeks && a.every_week },
                                      `Ai adăugat ${a.course} cu ${audienceLabel(a)}`,
                                    ),
                                  )
                                }
                              >
                                <Plus className="size-3.5" /> Adaugă suplimentar
                              </Button>
                              <Button
                                size="sm"
                                variant="primary"
                                loading={busy === `s${a.id}`}
                                onClick={() =>
                                  run(`s${a.id}`, () =>
                                    addOverride(
                                      {
                                        action: "swap",
                                        source_id: s.id,
                                        target_id: a.id,
                                        both_weeks: bothWeeks && a.every_week,
                                      },
                                      `Mutat la ${audienceLabel(a)} · ${DAYS_SHORT[a.day]} ${shortTime(a.start)}`,
                                    ),
                                  )
                                }
                              >
                                <ArrowRightLeft className="size-3.5" /> Mută aici
                              </Button>
                            </>
                          )
                        }
                      />
                    ))}
                  </div>
                )}
              </section>
            )}
            {(locked || mandatory) && (
              <InfoBox tone="amber">
                {mandatory
                  ? "Această activitate are prezență obligatorie cu grupa ta, așa că alternativele de la alte grupe sunt ascunse."
                  : `Toate orele de ${kindLower} ${s.course} sunt blocate la grupa ta, așa că alternativele de la alte grupe sunt ascunse.`}
              </InfoBox>
            )}
          </>
        )}
      </div>
    </Sheet>
  );
}

export interface SlotRef {
  day: number;
  start: string;
  end: string;
  week: Week;
  /** Calendar date of the slot, when known */
  date?: ISODate;
}

/** Classes other groups have in a free slot of the student's schedule. */
export function SlotSheet({ slot, onClose }: { slot: SlotRef | null; onClose: () => void }) {
  const { profile, version } = useApp();
  const addOverride = useOverrideAction();
  const [results, setResults] = useState<AnnotatedOffering[] | null>(null);
  const [busy, setBusy] = useState<number | null>(null);

  useEffect(() => {
    setResults(null);
    if (!slot || !profile) return;
    let cancelled = false;
    api
      .search({ profile_id: profile.id, week: slot.week, day: slot.day, start: slot.start })
      .then((r) => !cancelled && setResults(r.results))
      .catch(() => !cancelled && setResults([]));
    return () => {
      cancelled = true;
    };
  }, [slot, profile, version]);

  if (!slot) return <Sheet open={false} onClose={onClose} title="">{null}</Sheet>;

  return (
    <Sheet open onClose={onClose} title="Interval liber" subtitle={whenLabel(slot.day, slot.start, slot.end, slot.week, slot.date)}>
      <p className="mb-3 text-sm text-slate-500 dark:text-slate-400">
        Orele pe care alte grupe le au în acest interval. Adaugă una pentru o oră suplimentară sau de recuperare.
      </p>
      {results === null ? (
        <div className="flex justify-center py-8">
          <Spinner />
        </div>
      ) : results.length === 0 ? (
        <div className="flex flex-col items-center py-8 text-center text-sm text-slate-500 dark:text-slate-400">
          <SearchX className="mb-2 size-6" />
          Nicio altă grupă nu are ore în acest interval.
        </div>
      ) : (
        <div className="space-y-2">
          {results.map((r) => (
            <OfferingRow
              key={r.id}
              o={r}
              actions={
                r.added_override_id ? (
                  <Badge tone="violet">Deja adăugată</Badge>
                ) : r.locked ? (
                  <span className="text-xs text-amber-600 dark:text-amber-400">Blocată — participi cu grupa ta</span>
                ) : (
                  <Button
                    size="sm"
                    variant="primary"
                    loading={busy === r.id}
                    onClick={async () => {
                      setBusy(r.id);
                      const ok = await addOverride(
                        { action: "extra", target_id: r.id },
                        `Ai adăugat ${r.course} cu ${audienceLabel(r)}`,
                      );
                      setBusy(null);
                      if (ok) onClose();
                    }}
                  >
                    <Plus className="size-3.5" /> Adaugă în orarul meu
                  </Button>
                )
              }
            />
          ))}
        </div>
      )}
    </Sheet>
  );
}
