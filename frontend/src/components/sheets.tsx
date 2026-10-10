import { ArrowRightLeft, Lock, Plus, SearchX, Undo2, Unlock } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { api, ApiError, type AnnotatedOffering, type TimetableItem, type Week } from "../api";
import { audienceLabel, DAYS, KIND, lockKey, shortTime, timeRange, WEEK_LABEL, WEEK_RO } from "../lib/format";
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
        toast(e instanceof Error ? e.message : "Something went wrong", "error");
        return false;
      }
    },
    [profile, toast, bump],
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
        toast(e instanceof Error ? e.message : "Could not undo", "error");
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

export function ClassSheet({ item, onClose }: { item: TimetableItem | null; onClose: () => void }) {
  const { profile, updateProfile } = useApp();
  const addOverride = useOverrideAction();
  const removeOverride = useRemoveOverride();
  const [alts, setAlts] = useState<AnnotatedOffering[] | null>(null);
  const [scope, setScope] = useState<"same" | "all">("same");
  const [bothWeeks, setBothWeeks] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  const s = item?.session;
  const isNative = item?.status === "native";
  const locked = !!s && !!profile?.locked.includes(lockKey(s.course, s.kind));

  useEffect(() => {
    setAlts(null);
    setScope("same");
    if (!profile || !s || !isNative || locked) return;
    let cancelled = false;
    api
      .alternatives(profile.id, s.id)
      .then((r) => !cancelled && setAlts(r.alternatives))
      .catch(() => !cancelled && setAlts([]));
    return () => {
      cancelled = true;
    };
  }, [profile, s, isNative, locked]);

  if (!item || !s) return <Sheet open={false} onClose={onClose} title="">{null}</Sheet>;

  const toggleLock = () => {
    if (!profile) return;
    const key = lockKey(s.course, s.kind);
    const next = locked ? profile.locked.filter((k) => k !== key) : [...profile.locked, key];
    void updateProfile({ locked: next });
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
      subtitle={`${DAYS[s.day]} · ${timeRange(s)} · ${WEEK_LABEL[s.week]} week (${WEEK_RO[s.week]})`}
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
              You're attending this with <b>{audienceLabel(item.moved_to)}</b> on {DAYS[item.moved_to.day]},{" "}
              {timeRange(item.moved_to)} ({WEEK_LABEL[item.moved_to.week].toLowerCase()} week) instead.
            </p>
            <Button
              size="sm"
              className="mt-2"
              loading={busy === "undo"}
              onClick={() => run("undo", () => removeOverride(item.override_id!, "Swap undone"))}
            >
              <Undo2 className="size-3.5" /> Undo swap
            </Button>
          </InfoBox>
        )}

        {(item.status === "swap" || item.status === "extra") && item.override_id && (
          <InfoBox tone="violet">
            <p>
              {item.status === "swap" && item.replaces ? (
                <>
                  Pulled from <b>{audienceLabel(s)}</b>. Replaces your class on {DAYS[item.replaces.day]},{" "}
                  {timeRange(item.replaces)}.
                </>
              ) : (
                <>
                  Supplementary class with <b>{audienceLabel(s)}</b>.
                </>
              )}
            </p>
            <Button
              size="sm"
              className="mt-2"
              loading={busy === "undo"}
              onClick={() =>
                run("undo", () =>
                  removeOverride(item.override_id!, item.status === "swap" ? "Swap undone" : "Extra class removed"),
                )
              }
            >
              <Undo2 className="size-3.5" /> {item.status === "swap" ? "Undo swap" : "Remove from my schedule"}
            </Button>
          </InfoBox>
        )}

        {isNative && (
          <>
            <div className="flex items-center justify-between gap-4 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200 dark:bg-white/[0.03] dark:ring-white/10">
              <div className="flex items-start gap-2.5">
                {locked ? (
                  <Lock className="mt-0.5 size-4 shrink-0 text-amber-500" />
                ) : (
                  <Unlock className="mt-0.5 size-4 shrink-0 text-slate-400" />
                )}
                <div>
                  <div className="text-sm font-medium">Lock {KIND[s.kind].label.toLowerCase()}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Mandatory attendance with your own group — blocks swaps and pulls for {s.course}{" "}
                    {KIND[s.kind].label.toLowerCase()}s.
                  </div>
                </div>
              </div>
              <Switch checked={locked} onChange={toggleLock} label={`Lock ${s.course} ${KIND[s.kind].label}`} />
            </div>

            {!locked && (
              <section>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">Same {KIND[s.kind].label.toLowerCase()} in other groups</h3>
                  {otherWeekCount > 0 && (
                    <Segmented
                      label="Week filter"
                      value={scope}
                      onChange={setScope}
                      options={[
                        { value: "same", label: `${WEEK_LABEL[s.week]} wk` },
                        { value: "all", label: "Both weeks" },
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
                    Apply to both odd and even weeks when possible
                  </label>
                )}
                {alts === null ? (
                  <div className="flex justify-center py-6">
                    <Spinner />
                  </div>
                ) : visible.length === 0 ? (
                  <p className="rounded-xl bg-slate-50 p-4 text-center text-sm text-slate-500 dark:bg-white/[0.03] dark:text-slate-400">
                    {alts.length
                      ? "No alternatives this week type — try “Both weeks”."
                      : "No other group has this class."}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {visible.map((a) => (
                      <OfferingRow
                        key={a.id}
                        o={a}
                        actions={
                          a.added_override_id ? (
                            <Badge tone="violet">Already added</Badge>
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
                                      `Added ${a.course} with ${audienceLabel(a)}`,
                                    ),
                                  )
                                }
                              >
                                <Plus className="size-3.5" /> Add as extra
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
                                      `Swapped to ${audienceLabel(a)} · ${DAYS[a.day].slice(0, 3)} ${shortTime(a.start)}`,
                                    ),
                                  )
                                }
                              >
                                <ArrowRightLeft className="size-3.5" /> Swap to this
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
            {locked && (
              <InfoBox tone="amber">
                This class is locked to your group, so alternatives from other groups are hidden.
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
    <Sheet
      open
      onClose={onClose}
      title="Free slot"
      subtitle={`${DAYS[slot.day]} · ${shortTime(slot.start)}–${shortTime(slot.end)} · ${WEEK_LABEL[slot.week]} week (${WEEK_RO[slot.week]})`}
    >
      <p className="mb-3 text-sm text-slate-500 dark:text-slate-400">
        Classes other groups have at this time. Add one to attend a supplementary or make-up session.
      </p>
      {results === null ? (
        <div className="flex justify-center py-8">
          <Spinner />
        </div>
      ) : results.length === 0 ? (
        <div className="flex flex-col items-center py-8 text-center text-sm text-slate-500 dark:text-slate-400">
          <SearchX className="mb-2 size-6" />
          Nothing scheduled for other groups in this slot.
        </div>
      ) : (
        <div className="space-y-2">
          {results.map((r) => (
            <OfferingRow
              key={r.id}
              o={r}
              actions={
                r.added_override_id ? (
                  <Badge tone="violet">Already added</Badge>
                ) : r.locked ? (
                  <span className="text-xs text-amber-600 dark:text-amber-400">Locked — attend with your group</span>
                ) : (
                  <Button
                    size="sm"
                    variant="primary"
                    loading={busy === r.id}
                    onClick={async () => {
                      setBusy(r.id);
                      const ok = await addOverride(
                        { action: "extra", target_id: r.id },
                        `Added ${r.course} with ${audienceLabel(r)}`,
                      );
                      setBusy(null);
                      if (ok) onClose();
                    }}
                  >
                    <Plus className="size-3.5" /> Add to my week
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
