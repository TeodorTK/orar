import {
  AlertTriangle,
  ArrowRightLeft,
  CalendarClock,
  Check,
  FileSpreadsheet,
  Lock,
  Monitor,
  Moon,
  Pencil,
  Plus,
  Sun,
  Trash2,
  RefreshCw,
} from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { api, type CheckStatus, type MandatoryEntry, type OverrideInfo, type ScheduleInfo, type Theme } from "../api";
import { ChangeList } from "../components/updates";
import { CreateProfileForm, GroupPicker, UploadCard } from "../components/forms";
import { Badge, Button, Card, inputClass, Segmented, Spinner, Switch } from "../components/ui";
import { formatDayMonth, formatWeekRange, mondayOf, parityOf, todayISO, weekdayOf } from "../lib/calendar";
import { audienceLabel, cx, DAYS, DAYS_SHORT, KIND, lockKey, plural, timeRange, WEEK_LABEL, WEEK_RO } from "../lib/format";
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
      <h1 className="text-2xl font-semibold tracking-tight">Setări</h1>
      <ProfilesSection />
      {profile && meta?.schedule && <ClassSection />}
      <CalendarSection />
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
    if (!profile || !window.confirm(`Ștergi profilul „${profile.name}” și toate setările lui?`)) return;
    try {
      await api.deleteProfile(profile.id);
      const list = await refreshProfiles();
      selectProfile(list[0]?.id ?? null);
      toast("Profilul a fost șters");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Profilul nu a putut fi șters", "error");
    }
  };

  return (
    <Section
      title="Profil student"
      description="Fiecare profil are propria grupă, temă, materii blocate și modificări de orar."
      action={
        !creating && (
          <Button size="sm" onClick={() => setCreating(true)}>
            <Plus className="size-3.5" /> Nou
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
                    {p.group_code ? `${p.group_code}${p.subgroup ? ` · ${p.subgroup}` : ""}` : "Fără grupă"}
                    {p.override_count > 0 && ` · ${plural(p.override_count, "modificare", "modificări")}`}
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
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                className={inputClass}
                autoFocus
                maxLength={80}
                aria-label="Nume profil"
              />
              <Button type="submit" variant="primary">
                Salvează
              </Button>
              <Button type="button" variant="ghost" onClick={() => setRenaming(false)}>
                Renunță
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
                <Pencil className="size-3.5" /> Redenumește
              </Button>
              <Button size="sm" variant="danger" onClick={remove}>
                <Trash2 className="size-3.5" /> Șterge profilul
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
              Renunță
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

  const change = async (group: string | null, subgroup: string | null) => {
    if (group === profile.group_code && subgroup === profile.subgroup) return;
    const lost = [
      profile.override_count > 0 && plural(profile.override_count, "modificare de orar", "modificări de orar"),
      profile.mandatory.length > 0 &&
        plural(profile.mandatory.length, "activitate obligatorie", "activități obligatorii"),
    ].filter(Boolean);
    if (lost.length && !window.confirm(`Schimbarea grupei șterge ${lost.join(" și ")}. Continui?`)) return;
    const p = await updateProfile({ group_code: group, subgroup });
    if (p?.cleared_overrides) toast(`Au fost șterse ${plural(p.cleared_overrides, "modificare", "modificări")}`, "info");
  };

  return (
    <Section title="Grupă" description="Orarul tău de bază este filtrat după grupă și subgrupă.">
      <GroupPicker group={profile.group_code} subgroup={profile.subgroup} onChange={change} />
    </Section>
  );
}

function CalendarSection() {
  const { meta } = useApp();
  const cal = meta?.calendar;
  if (!cal) return null;
  const today = todayISO();
  const parity = parityOf(today, { date: cal.anchor_date, parity: cal.anchor_parity });

  return (
    <Section
      title="Calendar"
      description="Tipul săptămânii (pară / impară) se calculează automat după data de azi, în ora României."
    >
      <div className="flex items-start gap-3 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200 dark:bg-white/[0.03] dark:ring-white/10">
        <CalendarClock className="mt-0.5 size-5 shrink-0 text-indigo-500" />
        <div className="text-sm">
          <div>
            Azi este{" "}
            <b>
              {DAYS[weekdayOf(today)].toLowerCase()}, {formatDayMonth(today)}
            </b>
            , în săptămâna <b>{formatWeekRange(mondayOf(today))}</b>, care este{" "}
            <b>{WEEK_LABEL[parity]} ({WEEK_RO[parity]})</b>.
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Referință: săptămâna {formatWeekRange(mondayOf(cal.anchor_date))} este {WEEK_LABEL[cal.anchor_parity]};
            săptămânile alternează de fiecare luni. Fus orar: {cal.timezone}. Administratorul poate schimba referința prin
            variabilele <code>WEEK_ANCHOR_DATE</code> și <code>WEEK_ANCHOR_PARITY</code>.
          </div>
        </div>
      </div>
    </Section>
  );
}

function AppearanceSection() {
  const { theme, setTheme } = useApp();
  return (
    <Section title="Aspect" description="„Sistem” urmează setarea de luminos/întunecat a dispozitivului.">
      <Segmented<Theme>
        label="Temă"
        value={theme}
        onChange={setTheme}
        className="w-full sm:w-auto"
        options={[
          {
            value: "system",
            label: (
              <span className="flex items-center justify-center gap-1.5">
                <Monitor className="size-4" /> Sistem
              </span>
            ),
          },
          {
            value: "light",
            label: (
              <span className="flex items-center justify-center gap-1.5">
                <Sun className="size-4" /> Luminos
              </span>
            ),
          },
          {
            value: "dark",
            label: (
              <span className="flex items-center justify-center gap-1.5">
                <Moon className="size-4" /> Întunecat
              </span>
            ),
          },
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
    if (p?.cleared_overrides)
      toast(
        `Au fost eliminate ${plural(p.cleared_overrides, "modificare", "modificări")} pentru materiile blocate`,
        "info",
      );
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
      title="Prezență obligatorie"
      description="Activitățile obligatorii rămân la grupa ta: nu pot fi mutate, iar nicio oră de la altă grupă nu poate fi adăugată peste ele."
      action={
        locked.size + profile.mandatory.length + profile.mandatory_changes > 0 && (
          <Badge tone="amber">
            <Lock className="size-3" /> {locked.size + profile.mandatory.length + profile.mandatory_changes}
          </Badge>
        )
      }
    >
      <MandatoryList />

      <h3 className="mt-6 mb-1 text-sm font-semibold">Pe materie</h3>
      <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">
        Blochează toate orele unei materii (după tip): nu pot fi mutate și nici preluate de la alte grupe.
      </p>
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
              <Switch
                checked={all}
                onChange={(v) => toggleCourse(c.course, c.kinds, v)}
                label={`Blochează toate activitățile ${c.course}`}
              />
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
        Arată materiile tuturor grupelor
      </label>
    </Section>
  );
}

/** Specific activities marked "prezență obligatorie". */
function MandatoryList() {
  const { profile, version, refreshProfiles, bump, toast } = useApp();
  const [list, setList] = useState<MandatoryEntry[] | null>(null);

  useEffect(() => {
    if (!profile) return;
    let cancelled = false;
    api
      .mandatory(profile.id)
      .then((l) => !cancelled && setList(l))
      .catch(() => !cancelled && setList([]));
    return () => {
      cancelled = true;
    };
  }, [profile, version]);

  if (!profile) return null;

  const remove = async (m: MandatoryEntry) => {
    try {
      await api.unmarkMandatory(profile.id, m.override_id ? { override_id: m.override_id } : { key: m.key });
      await refreshProfiles();
      bump();
      toast("Prezența obligatorie a fost eliminată");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Modificarea nu a putut fi salvată", "error");
    }
  };

  return (
    <div>
      <h3 className="mb-1 text-sm font-semibold">Activități marcate</h3>
      {list === null ? (
        <Spinner />
      ) : list.length === 0 ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Nicio activitate marcată. Apasă pe lacătul unei ore din <i>Orarul meu</i> ca s-o marchezi.
        </p>
      ) : (
        <ul className="mt-2 space-y-2">
          {list.map((m) => {
            const { key, session: s } = m;
            return (
              <li
                key={m.override_id ?? key}
                className={cx(
                  "flex items-center gap-3 rounded-xl p-3 text-sm ring-1",
                  s
                    ? "bg-amber-50/60 ring-amber-200 dark:bg-amber-500/5 dark:ring-amber-500/30"
                    : "bg-slate-50 ring-slate-200 dark:bg-white/[0.02] dark:ring-white/10",
                )}
              >
                <Lock className={cx("size-4 shrink-0", s ? "text-amber-500" : "text-slate-400")} />
                <div className="min-w-0 flex-1">
                  {s ? (
                    <>
                      <b>{s.course}</b> {KIND[s.kind].label.toLowerCase()} · {DAYS[s.day]} {timeRange(s)}
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {s.every_week ? "în fiecare săptămână" : `doar în săptămânile ${s.week === "odd" ? "impare" : "pare"}`}
                        {s.room && ` · sala ${s.room}`}
                      </div>
                      {m.action && (
                        <div className="mt-0.5 text-xs font-medium text-cyan-700 dark:text-cyan-300">
                          {m.action === "swap" && m.replaces
                            ? `Mutată la ${audienceLabel(s)} (în loc de ${DAYS_SHORT[m.replaces.day]} ${timeRange(m.replaces)})`
                            : `Suplimentară cu ${audienceLabel(s)}`}
                        </div>
                      )}
                    </>
                  ) : (
                    <span className="text-slate-500">
                      {key.split("|").slice(4).join(" · ")} (nu mai există în orar)
                    </span>
                  )}
                </div>
                <button
                  onClick={() => void remove(m)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-rose-600 dark:hover:bg-white/10"
                  aria-label="Elimină prezența obligatorie"
                  title={m.action ? "Elimină marcajul (modificarea rămâne)" : "Elimină marcajul"}
                >
                  <Trash2 className="size-4" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function OverrideLine({ o }: { o: OverrideInfo }) {
  const t = o.target;
  if (!t)
    return (
      <span className="text-slate-500">{o.target_key.split("|").slice(4).join(" · ")} (nu mai există în orar)</span>
    );
  return (
    <span>
      <b>{t.course}</b> {KIND[t.kind].label.toLowerCase()} · {DAYS_SHORT[t.day]} {timeRange(t)} · săpt.{" "}
      {WEEK_LABEL[t.week]} · cu {audienceLabel(t)}
      {o.action === "swap" && o.source && (
        <span className="text-slate-500 dark:text-slate-400">
          {" "}
          (în loc de {DAYS_SHORT[o.source.day]} {timeRange(o.source)})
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
    toast("Modificarea a fost eliminată");
    bump();
  };
  const clearAll = async () => {
    const locked = list?.filter((o) => o.mandatory).length ?? 0;
    const note = locked ? ` Cele cu prezență obligatorie (${locked}) se păstrează.` : "";
    if (!window.confirm(`Elimini toate schimburile și orele suplimentare?${note}`)) return;
    const r = await api.clearOverrides(profile.id);
    toast(
      r.kept
        ? `Au fost eliminate ${plural(r.removed, "modificare", "modificări")}; ${plural(r.kept, "modificare obligatorie a", "modificări obligatorii au")} fost păstrat${r.kept === 1 ? "ă" : "e"}`
        : "Toate modificările au fost eliminate",
    );
    bump();
  };

  return (
    <Section
      title="Modificări de orar"
      description="Orele mutate la alte grupe sau adăugate suplimentar."
      action={
        list &&
        list.length > 0 && (
          <Button size="sm" variant="ghost" onClick={clearAll}>
            Elimină tot
          </Button>
        )
      }
    >
      {list === null ? (
        <Spinner />
      ) : list.length === 0 ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Nicio modificare încă. Apasă pe o oră din <i>Orarul meu</i> pentru a vedea alternative la alte grupe.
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
                <ArrowRightLeft className="mt-0.5 size-4 shrink-0 text-cyan-500" />
              ) : (
                <Plus className="mt-0.5 size-4 shrink-0 text-indigo-500" />
              )}
              <div className="min-w-0 flex-1">
                <div className="mb-0.5 flex items-center gap-2 text-xs font-medium tracking-wide text-slate-400 uppercase">
                  {o.stale ? "Depășită" : o.action === "swap" ? "Schimb" : "Suplimentară"}
                  {o.mandatory && (
                    <Badge tone="amber">
                      <Lock className="size-3" /> Obligatoriu
                    </Badge>
                  )}
                </div>
                <OverrideLine o={o} />
              </div>
              {o.mandatory ? (
                <span
                  className="p-1.5 text-amber-500"
                  title="Fixată: dezactivează prezența obligatorie ca să o poți elimina"
                  aria-label="Fixată prin prezență obligatorie"
                >
                  <Lock className="size-4" />
                </span>
              ) : (
                <button
                  onClick={() => void remove(o.id)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-rose-600 dark:hover:bg-white/10"
                  aria-label="Elimină modificarea"
                >
                  <Trash2 className="size-4" />
                </button>
              )}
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
      toast(e instanceof Error ? e.message : "Operația a eșuat", "error");
    }
  };

  return (
    <Section
      id="schedule-file"
      title="Fișierul orarului"
      description="Orarul oficial IESC este descărcat automat când apare o versiune nouă (doar anul 4 AIA). La materiile modificate, schimburile și marcajele de prezență obligatorie se resetează; restul se păstrează."
    >
      {active && (
        <div className="mb-4 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200 dark:bg-white/[0.03] dark:ring-white/10">
          <div className="flex items-start gap-3">
            <FileSpreadsheet className="mt-0.5 size-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{active.name}</div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {plural(active.stats.groups, "grupă", "grupe")} · {plural(active.stats.courses, "materie", "materii")} ·{" "}
                {plural(active.stats.sessions, "interval orar", "intervale orare")} · încărcat la{" "}
                {new Date(active.uploaded_at).toLocaleDateString("ro-RO", { timeZone: "Europe/Bucharest" })}
              </div>
            </div>
            <Badge tone="indigo">Activ</Badge>
          </div>
          {active.stats.warnings.length > 0 && (
            <details className="mt-2 text-xs text-amber-700 dark:text-amber-300">
              <summary className="cursor-pointer">
                {plural(active.stats.warnings.length, "avertisment", "avertismente")} la import
              </summary>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                {active.stats.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
      {active?.stats.revision?.previous_name && (
        <details className="mb-4 text-sm">
          <summary className="cursor-pointer text-slate-600 dark:text-slate-300">
            Față de {active.stats.revision.previous_name}:{" "}
            {active.stats.revision.changes.length
              ? plural(active.stats.revision.changes.length, "materie modificată", "materii modificate")
              : "nicio modificare la grupele tale"}
          </summary>
          {active.stats.revision.changes.length > 0 && (
            <div className="mt-2">
              <ChangeList changes={active.stats.revision.changes} />
            </div>
          )}
        </details>
      )}
      <AutoCheckCard onImported={() => act(async () => undefined, "Orarul a fost actualizat")} />
      <UploadCard onUploaded={() => void reload()} />

      {list && list.length > 1 && (
        <div className="mt-5">
          <h3 className="mb-2 text-sm font-semibold">Încărcări anterioare</h3>
          <ul className="divide-y divide-slate-100 dark:divide-white/5">
            {list
              .filter((s) => !s.is_active)
              .map((s) => (
                <li key={s.id} className="flex items-center gap-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm">{s.name}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {new Date(s.uploaded_at).toLocaleString("ro-RO", { timeZone: "Europe/Bucharest" })} ·{" "}
                      {plural(s.stats.sessions, "interval", "intervale")}
                    </div>
                  </div>
                  <Button size="sm" onClick={() => act(() => api.activateSchedule(s.id), "Orarul activ a fost schimbat")}>
                    Folosește
                  </Button>
                  <button
                    onClick={() =>
                      window.confirm(`Ștergi „${s.name}”?`) && act(() => api.deleteSchedule(s.id), "Încărcarea a fost ștearsă")
                    }
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-rose-600 dark:hover:bg-white/10"
                    aria-label={`Șterge ${s.name}`}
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

function AutoCheckCard({ onImported }: { onImported: () => void }) {
  const { toast } = useApp();
  const [status, setStatus] = useState<CheckStatus | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api
      .checkStatus()
      .then(setStatus)
      .catch(() => setStatus(null));
  }, []);

  if (!status) return null;
  const run = async () => {
    setBusy(true);
    try {
      const r = await api.runCheck();
      setStatus(r);
      if (r.status === "imported") onImported();
      else toast(r.message, r.status === "error" ? "error" : "info");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Verificarea a eșuat", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl p-3 text-sm ring-1 ring-slate-200 dark:ring-white/10">
      <RefreshCw className="size-5 shrink-0 text-indigo-600 dark:text-indigo-400" />
      <div className="min-w-0 flex-1">
        <div className="font-medium">
          {status.enabled
            ? `Verificare automată pe site-ul facultății, la fiecare ${status.interval_hours} ore`
            : "Verificarea automată este dezactivată"}
        </div>
        <div className="text-xs text-slate-500 dark:text-slate-400">
          {status.at
            ? `Ultima verificare: ${new Date(status.at).toLocaleString("ro-RO", { timeZone: "Europe/Bucharest" })} · ${status.message}`
            : status.message}
        </div>
      </div>
      <Button size="sm" loading={busy} onClick={() => void run()}>
        Verifică acum
      </Button>
    </div>
  );
}
