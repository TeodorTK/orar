import {
  AlertTriangle,
  ArrowRightLeft,
  Check,
  FileSpreadsheet,
  Lock,
  Monitor,
  Moon,
  Pencil,
  Plus,
  Sun,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { api, type OverrideInfo, type ScheduleInfo, type Theme } from "../api";
import { CreateProfileForm, GroupPicker, UploadCard } from "../components/forms";
import { Badge, Button, Card, inputClass, Segmented, Spinner, Switch } from "../components/ui";
import { audienceLabel, currentWeek, cx, DAYS_SHORT, KIND, lockKey, timeRange, WEEK_LABEL } from "../lib/format";
import { useApp } from "../store";

function Section({
  title,
  description,
  children,
  action,
  id,
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
  action?: ReactNode;
  id?: string;
}) {
  return (
    <Card className="p-4 sm:p-6">
      <section id={id} className="scroll-mt-24">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">{title}</h2>
            {description && <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">{description}</p>}
          </div>
          {action}
        </div>
        {children}
      </section>
    </Card>
  );
}

export function SettingsView() {
  const { profile, meta } = useApp();
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
      <ProfilesSection />
      {profile && meta?.schedule && <ClassSection />}
      <AppearanceSection />
      {profile && meta?.schedule && <LocksSection />}
      {profile && meta?.schedule && <ChangesSection />}
      <ScheduleFileSection />
    </div>
  );
}

function ProfilesSection() {
  const { profiles, profile, selectProfile, updateProfile, refreshProfiles, toast } = useApp();
  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState("");

  const remove = async () => {
    if (!profile || !window.confirm(`Delete profile “${profile.name}” and all its settings?`)) return;
    try {
      await api.deleteProfile(profile.id);
      const list = await refreshProfiles();
      selectProfile(list[0]?.id ?? null);
      toast("Profile deleted");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not delete", "error");
    }
  };

  return (
    <Section
      title="Student profile"
      description="Each profile has its own group, theme, locked courses and cross-group changes."
      action={
        !creating && (
          <Button size="sm" onClick={() => setCreating(true)}>
            <Plus className="size-3.5" /> New
          </Button>
        )
      }
    >
      {profiles.length > 0 && (
        <div className="grid gap-2 sm:grid-cols-2">
          {profiles.map((p) => {
            const active = p.id === profile?.id;
            return (
              <button
                key={p.id}
                onClick={() => selectProfile(p.id)}
                className={cx(
                  "flex items-center gap-3 rounded-xl p-3 text-left ring-1 transition",
                  active
                    ? "bg-indigo-50 ring-2 ring-indigo-500 dark:bg-indigo-500/10"
                    : "ring-slate-200 hover:bg-slate-50 dark:ring-white/10 dark:hover:bg-white/5",
                )}
                aria-pressed={active}
              >
                <span
                  className={cx(
                    "flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold",
                    active ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300",
                  )}
                >
                  {p.name.slice(0, 1).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{p.name}</span>
                  <span className="block text-xs text-slate-500 dark:text-slate-400">
                    {p.group_code ? `${p.group_code}${p.subgroup ? ` · ${p.subgroup}` : ""}` : "No group yet"}
                    {p.override_count > 0 && ` · ${p.override_count} changes`}
                  </span>
                </span>
                {active && <Check className="size-4 text-indigo-600 dark:text-indigo-400" />}
              </button>
            );
          })}
        </div>
      )}

      {profile && !creating && (
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4 dark:border-white/10">
          {renaming ? (
            <form
              className="flex w-full gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                if (name.trim()) await updateProfile({ name: name.trim() });
                setRenaming(false);
              }}
            >
              <input value={name} onChange={(e) => setName(e.target.value)} className={inputClass} autoFocus maxLength={80} />
              <Button type="submit" variant="primary">
                Save
              </Button>
              <Button type="button" variant="ghost" onClick={() => setRenaming(false)}>
                Cancel
              </Button>
            </form>
          ) : (
            <>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setName(profile.name);
                  setRenaming(true);
                }}
              >
                <Pencil className="size-3.5" /> Rename
              </Button>
              <Button size="sm" variant="danger" onClick={remove}>
                <Trash2 className="size-3.5" /> Delete profile
              </Button>
            </>
          )}
        </div>
      )}

      {(creating || profiles.length === 0) && (
        <div className={cx(profiles.length > 0 && "mt-4 border-t border-slate-100 pt-4 dark:border-white/10")}>
          <CreateProfileForm compact onCreated={() => setCreating(false)} />
          {creating && profiles.length > 0 && (
            <Button variant="ghost" className="mt-2" onClick={() => setCreating(false)}>
              Cancel
            </Button>
          )}
        </div>
      )}
    </Section>
  );
}

function ClassSection() {
  const { profile, updateProfile, toast } = useApp();
  if (!profile) return null;
  const week = currentWeek(profile.semester_start);

  const change = async (group: string | null, subgroup: string | null) => {
    if (group === profile.group_code && subgroup === profile.subgroup) return;
    if (
      profile.override_count > 0 &&
      !window.confirm(`Changing your group clears your ${profile.override_count} cross-group change(s). Continue?`)
    )
      return;
    const p = await updateProfile({ group_code: group, subgroup });
    if (p?.cleared_overrides) toast(`Cleared ${p.cleared_overrides} change(s)`, "info");
  };

  return (
    <Section title="Group & week" description="Your native timetable is filtered by these.">
      <GroupPicker group={profile.group_code} subgroup={profile.subgroup} onChange={change} />
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium">Semester start date</span>
          <input
            type="date"
            value={profile.semester_start ?? ""}
            onChange={(e) => void updateProfile({ semester_start: e.target.value || null })}
            className={inputClass}
          />
        </label>
        <p className="self-end pb-2 text-sm text-slate-500 dark:text-slate-400">
          {week
            ? `This is week ${week.number} — ${week.week === "odd" ? "odd (impar)" : "even (par)"}. The timetable opens on it automatically.`
            : "Optional. Set it to auto-select the current odd/even week (week 1 = odd)."}
        </p>
      </div>
    </Section>
  );
}

function AppearanceSection() {
  const { theme, setTheme } = useApp();
  return (
    <Section title="Appearance" description="System follows your device's light/dark setting.">
      <Segmented<Theme>
        label="Theme"
        value={theme}
        onChange={setTheme}
        className="w-full sm:w-auto"
        options={[
          { value: "system", label: <span className="flex items-center justify-center gap-1.5"><Monitor className="size-4" /> System</span> },
          { value: "light", label: <span className="flex items-center justify-center gap-1.5"><Sun className="size-4" /> Light</span> },
          { value: "dark", label: <span className="flex items-center justify-center gap-1.5"><Moon className="size-4" /> Dark</span> },
        ]}
      />
    </Section>
  );
}

function LocksSection() {
  const { profile, meta, updateProfile, toast } = useApp();
  const [showAll, setShowAll] = useState(false);
  if (!profile || !meta) return null;

  const locked = new Set(profile.locked);
  const courses = meta.courses.filter((c) => showAll || !profile.group_code || c.groups.includes(profile.group_code));

  const save = async (next: Set<string>) => {
    const p = await updateProfile({ locked: [...next] });
    if (p?.cleared_overrides) toast(`Removed ${p.cleared_overrides} change(s) for locked courses`, "info");
  };
  const toggle = (key: string) => {
    const next = new Set(locked);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    void save(next);
  };
  const toggleCourse = (course: string, kinds: string[], on: boolean) => {
    const next = new Set(locked);
    for (const k of kinds) {
      if (on) next.add(lockKey(course, k));
      else next.delete(lockKey(course, k));
    }
    void save(next);
  };

  return (
    <Section
      title="Locked courses"
      description="Locked classes have mandatory attendance with your own group: they can't be swapped or pulled from other groups."
      action={
        locked.size > 0 && (
          <Badge tone="amber">
            <Lock className="size-3" /> {locked.size}
          </Badge>
        )
      }
    >
      <div className="divide-y divide-slate-100 dark:divide-white/5">
        {courses.map((c) => {
          const all = c.kinds.every((k) => locked.has(lockKey(c.course, k)));
          return (
            <div key={c.course} className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0">
              <div className="min-w-[7rem] flex-1 font-medium">{c.course}</div>
              <div className="flex flex-wrap gap-1.5">
                {c.kinds.map((k) => {
                  const on = locked.has(lockKey(c.course, k));
                  return (
                    <button
                      key={k}
                      onClick={() => toggle(lockKey(c.course, k))}
                      aria-pressed={on}
                      className={cx(
                        "flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium ring-1 transition",
                        on
                          ? "bg-amber-100 text-amber-800 ring-amber-300 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/40"
                          : "text-slate-500 ring-slate-200 hover:bg-slate-50 dark:text-slate-400 dark:ring-white/10 dark:hover:bg-white/5",
                      )}
                    >
                      {on && <Lock className="size-3" />}
                      {KIND[k].label}
                    </button>
                  );
                })}
              </div>
              <Switch checked={all} onChange={(v) => toggleCourse(c.course, c.kinds, v)} label={`Lock all ${c.course}`} />
            </div>
          );
        })}
      </div>
      <label className="mt-4 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
        <input
          type="checkbox"
          checked={showAll}
          onChange={(e) => setShowAll(e.target.checked)}
          className="size-4 rounded accent-indigo-600"
        />
        Show courses from all groups
      </label>
    </Section>
  );
}

function OverrideLine({ o }: { o: OverrideInfo }) {
  const t = o.target;
  if (!t) return <span className="text-slate-500">{o.target_key.split("|").slice(4).join(" · ")} (no longer in timetable)</span>;
  return (
    <span>
      <b>{t.course}</b> {KIND[t.kind].label.toLowerCase()} · {DAYS_SHORT[t.day]} {timeRange(t)} ·{" "}
      {WEEK_LABEL[t.week].toLowerCase()} wk · with {audienceLabel(t)}
      {o.action === "swap" && o.source && (
        <span className="text-slate-500 dark:text-slate-400">
          {" "}
          (instead of {DAYS_SHORT[o.source.day]} {timeRange(o.source)})
        </span>
      )}
    </span>
  );
}

function ChangesSection() {
  const { profile, version, bump, toast } = useApp();
  const [list, setList] = useState<OverrideInfo[] | null>(null);

  useEffect(() => {
    if (!profile) return;
    let cancelled = false;
    api
      .overrides(profile.id)
      .then((l) => !cancelled && setList(l))
      .catch(() => !cancelled && setList([]));
    return () => {
      cancelled = true;
    };
  }, [profile, version]);

  if (!profile) return null;

  const remove = async (id: number) => {
    await api.removeOverride(profile.id, id);
    toast("Change removed");
    bump();
  };
  const clearAll = async () => {
    if (!window.confirm("Remove all swaps and extra classes?")) return;
    await api.clearOverrides(profile.id);
    toast("All changes cleared");
    bump();
  };

  return (
    <Section
      title="Cross-schedule changes"
      description="Classes you swapped to or added from other groups."
      action={
        list && list.length > 0 && (
          <Button size="sm" variant="ghost" onClick={clearAll}>
            Clear all
          </Button>
        )
      }
    >
      {list === null ? (
        <Spinner />
      ) : list.length === 0 ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">
          No changes yet. Tap a class in <i>My week</i> to find alternatives in other groups.
        </p>
      ) : (
        <ul className="space-y-2">
          {list.map((o) => (
            <li
              key={o.id}
              className={cx(
                "flex items-start gap-3 rounded-xl p-3 text-sm ring-1",
                o.stale
                  ? "bg-amber-50 ring-amber-200 dark:bg-amber-500/10 dark:ring-amber-500/30"
                  : "ring-slate-200 dark:ring-white/10",
              )}
            >
              {o.stale ? (
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-500" />
              ) : o.action === "swap" ? (
                <ArrowRightLeft className="mt-0.5 size-4 shrink-0 text-violet-500" />
              ) : (
                <Plus className="mt-0.5 size-4 shrink-0 text-indigo-500" />
              )}
              <div className="min-w-0 flex-1">
                <div className="mb-0.5 text-xs font-medium tracking-wide text-slate-400 uppercase">
                  {o.stale ? "Outdated" : o.action === "swap" ? "Swap" : "Extra"}
                </div>
                <OverrideLine o={o} />
              </div>
              <button
                onClick={() => void remove(o.id)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-rose-600 dark:hover:bg-white/10"
                aria-label="Remove change"
              >
                <Trash2 className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function ScheduleFileSection() {
  const { meta, refreshMeta, bump, toast } = useApp();
  const [list, setList] = useState<ScheduleInfo[] | null>(null);
  const active = meta?.schedule;

  const reload = useCallback(
    () =>
      api
        .schedules()
        .then(setList)
        .catch(() => setList([])),
    [],
  );
  useEffect(() => {
    void reload();
  }, [reload, active?.id]);

  const act = async (fn: () => Promise<unknown>, msg: string) => {
    try {
      await fn();
      await refreshMeta();
      await reload();
      bump();
      toast(msg);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed", "error");
    }
  };

  return (
    <Section
      id="schedule-file"
      title="Timetable file"
      description="Upload a new revision of the IESC Excel timetable. Your swaps are kept when the same classes still exist."
    >
      {active && (
        <div className="mb-4 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200 dark:bg-white/[0.03] dark:ring-white/10">
          <div className="flex items-start gap-3">
            <FileSpreadsheet className="mt-0.5 size-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{active.name}</div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {active.stats.groups} groups · {active.stats.courses} courses · {active.stats.sessions} class slots ·
                uploaded {new Date(active.uploaded_at).toLocaleDateString()}
              </div>
            </div>
            <Badge tone="indigo">Active</Badge>
          </div>
          {active.stats.warnings.length > 0 && (
            <details className="mt-2 text-xs text-amber-700 dark:text-amber-300">
              <summary className="cursor-pointer">{active.stats.warnings.length} parser warning(s)</summary>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                {active.stats.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
      <UploadCard onUploaded={() => void reload()} />

      {list && list.length > 1 && (
        <div className="mt-5">
          <h3 className="mb-2 text-sm font-semibold">Previous uploads</h3>
          <ul className="divide-y divide-slate-100 dark:divide-white/5">
            {list
              .filter((s) => !s.is_active)
              .map((s) => (
                <li key={s.id} className="flex items-center gap-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm">{s.name}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {new Date(s.uploaded_at).toLocaleString()} · {s.stats.sessions} slots
                    </div>
                  </div>
                  <Button size="sm" onClick={() => act(() => api.activateSchedule(s.id), "Timetable switched")}>
                    Use
                  </Button>
                  <button
                    onClick={() =>
                      window.confirm(`Delete “${s.name}”?`) && act(() => api.deleteSchedule(s.id), "Upload deleted")
                    }
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-rose-600 dark:hover:bg-white/10"
                    aria-label={`Delete ${s.name}`}
                  >
                    <Trash2 className="size-4" />
                  </button>
                </li>
              ))}
          </ul>
        </div>
      )}
    </Section>
  );
}
