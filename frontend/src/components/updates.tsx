import { ArrowRight, BellRing } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api, type AppNotification, type ChangeEntry, type ScheduleChange } from "../api";
import { DAYS, formatProfessor, plural, shortTime } from "../lib/format";
import { useApp } from "../store";
import { Button, KindPill, Sheet } from "./ui";

const WEEKS = { both: "în fiecare săptămână", odd: "săpt. impară", even: "săpt. pară" } as const;

function Entry({ e, removed }: { e: ChangeEntry; removed?: boolean }) {
  return (
    <li className={removed ? "text-slate-400 line-through decoration-slate-300 dark:text-slate-500" : ""}>
      <span className="font-medium">
        {e.group}
        {e.subgroup && ` ${e.subgroup}`}
      </span>{" "}
      · {DAYS[e.day]} {shortTime(e.start)} · {e.room} · {formatProfessor(e.professor)} · {WEEKS[e.week]}
    </li>
  );
}

/** Course-by-course list of what a new timetable revision changed. */
export function ChangeList({ changes }: { changes: ScheduleChange[] }) {
  return (
    <ul className="space-y-3">
      {changes.map((c) => (
        <li
          key={`${c.course}|${c.kind}`}
          className="rounded-xl bg-slate-50 p-3 text-sm ring-1 ring-slate-200 dark:bg-white/[0.03] dark:ring-white/10"
        >
          <div className="mb-1.5 flex items-center gap-2">
            <KindPill kind={c.kind} />
            <span className="font-semibold">{c.course}</span>
            <span className="text-slate-500 dark:text-slate-400">{c.kind_label}</span>
            {c.status !== "changed" && (
              <span className="ml-auto text-xs text-slate-500">{c.status === "added" ? "nouă" : "eliminată"}</span>
            )}
          </div>
          <div className="grid gap-1 text-xs sm:grid-cols-[1fr_auto_1fr] sm:items-start">
            <ul className="space-y-0.5">
              {c.removed.map((e, i) => (
                <Entry key={i} e={e} removed />
              ))}
              {c.removed.length === 0 && <li className="text-slate-400">—</li>}
            </ul>
            <ArrowRight className="hidden size-3.5 text-slate-400 sm:mt-0.5 sm:block" />
            <ul className="space-y-0.5">
              {c.added.map((e, i) => (
                <Entry key={i} e={e} />
              ))}
              {c.added.length === 0 && <li className="text-slate-400">—</li>}
            </ul>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Shown once after a new timetable revision changed some courses. */
export function ScheduleUpdateNotice() {
  const { profile, meta, bump, refreshProfiles, refreshMeta } = useApp();
  const [notes, setNotes] = useState<AppNotification[]>([]);
  const profileId = profile?.id;
  const scheduleId = meta?.schedule?.id;

  useEffect(() => {
    if (!profileId) return;
    let alive = true;
    api
      .notifications(profileId, true)
      .then((list) => alive && setNotes(list))
      .catch(() => alive && setNotes([]));
    return () => {
      alive = false;
    };
  }, [profileId, scheduleId]);

  const close = useCallback(async () => {
    if (!profileId) return;
    setNotes([]);
    await api.readNotifications(profileId).catch(() => undefined);
    // the timetable and saved changes may differ from what the page loaded
    await Promise.all([refreshMeta(), refreshProfiles()]).catch(() => undefined);
    bump();
  }, [profileId, bump, refreshMeta, refreshProfiles]);

  if (!notes.length) return null;
  const latest = notes[0];
  const reset = notes.reduce(
    (acc, n) => ({ overrides: acc.overrides + n.data.reset.overrides, mandatory: acc.mandatory + n.data.reset.mandatory }),
    { overrides: 0, mandatory: 0 },
  );
  // newest revision first; a course listed by several revisions is shown once (latest)
  const seen = new Set<string>();
  const changes = notes
    .flatMap((n) => n.data.changes)
    .filter((c) => {
      const k = `${c.course}|${c.kind}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  const resetParts = [
    reset.overrides > 0 && plural(reset.overrides, "schimbare salvată", "schimbări salvate"),
    reset.mandatory > 0 && plural(reset.mandatory, "marcaj de prezență obligatorie", "marcaje de prezență obligatorie"),
  ].filter(Boolean);

  return (
    <Sheet
      open
      onClose={() => void close()}
      title={
        <span className="flex items-center gap-2">
          <BellRing className="size-5 text-indigo-600 dark:text-indigo-400" /> Orarul s-a schimbat
        </span>
      }
      subtitle={
        <>
          {latest.data.schedule_name} a înlocuit {latest.data.previous_name}.{" "}
          {plural(changes.length, "materie modificată", "materii modificate")}.
        </>
      }
      footer={
        <div className="flex justify-end pb-3">
          <Button variant="primary" onClick={() => void close()}>
            Am înțeles
          </Button>
        </div>
      }
    >
      <div
        className={
          "mb-4 rounded-xl p-3 text-sm ring-1 " +
          (resetParts.length
            ? "bg-amber-50 text-amber-900 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-200 dark:ring-amber-500/30"
            : "bg-emerald-50 text-emerald-900 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-200 dark:ring-emerald-500/30")
        }
      >
        {resetParts.length ? (
          <>
            La materiile de mai jos au fost resetate {resetParts.join(" și ")}. Restul orarului tău a rămas neschimbat.
          </>
        ) : (
          <>Nu aveai nimic salvat la aceste materii, deci orarul tău personalizat a rămas neschimbat.</>
        )}
      </div>
      <ChangeList changes={changes} />
    </Sheet>
  );
}
