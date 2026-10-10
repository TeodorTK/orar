import { AlertTriangle, CalendarDays, FileSpreadsheet, UserPlus } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, type Timetable as TimetableData, type TimetableItem, type Week } from "../api";
import { CreateProfileForm, GroupPicker, UploadCard } from "../components/forms";
import { ClassSheet, SlotSheet, type SlotRef } from "../components/sheets";
import { Timetable } from "../components/Timetable";
import { Badge, Button, Card, EmptyState, Segmented, Spinner } from "../components/ui";
import { currentWeek, cx, KIND } from "../lib/format";
import { useApp } from "../store";

export function ScheduleView({ goSettings }: { goSettings: () => void }) {
  const { meta, profile, version, updateProfile, toast } = useApp();
  const current = currentWeek(profile?.semester_start ?? null);
  const [week, setWeek] = useState<Week>(current?.week ?? "odd");
  const [data, setData] = useState<TimetableData | null>(null);
  const [loading, setLoading] = useState(false);
  const [openItem, setOpenItem] = useState<TimetableItem | null>(null);
  const [openSlot, setOpenSlot] = useState<SlotRef | null>(null);

  // Jump to the current week's parity when the profile (or its semester start) changes.
  useEffect(() => {
    const c = currentWeek(profile?.semester_start ?? null);
    if (c) setWeek(c.week);
  }, [profile?.id, profile?.semester_start]);

  const load = useCallback(async () => {
    if (!profile?.group_code || !meta?.schedule) return;
    setLoading(true);
    try {
      setData(await api.timetable(profile.id, week));
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not load the timetable", "error");
    } finally {
      setLoading(false);
    }
  }, [profile?.id, profile?.group_code, meta?.schedule, week, toast]);

  useEffect(() => {
    void load();
  }, [load, version]);

  const stats = useMemo(() => {
    const items = data?.items ?? [];
    const active = items.filter((i) => i.status !== "moved");
    return {
      count: active.length,
      swaps: items.filter((i) => i.status === "swap").length,
      extras: items.filter((i) => i.status === "extra").length,
      conflicts: active.filter((i) => i.conflict).length,
    };
  }, [data]);

  if (!meta?.schedule) {
    return (
      <Card className="mx-auto max-w-xl p-6">
        <EmptyState icon={FileSpreadsheet} title="No timetable yet">
          Upload the faculty Excel timetable (IESC format) to get started. Everyone using this app shares it.
        </EmptyState>
        <UploadCard />
      </Card>
    );
  }

  if (!profile) {
    return (
      <Card className="mx-auto max-w-xl p-6">
        <EmptyState icon={UserPlus} title="Create your profile">
          Profiles keep your group, subgroup, locked courses and cross-group changes. You can add more for friends
          sharing this device.
        </EmptyState>
        <CreateProfileForm />
      </Card>
    );
  }

  if (!profile.group_code || !meta.groups.some((g) => g.code === profile.group_code)) {
    return (
      <Card className="mx-auto max-w-xl p-6">
        <EmptyState icon={CalendarDays} title={profile.group_code ? "Group not found" : "Pick your group"}>
          {profile.group_code
            ? `“${profile.group_code}” isn't in the current timetable. Choose your group again.`
            : "Choose your group and subgroup to see your timetable."}
        </EmptyState>
        <GroupPicker
          group={null}
          subgroup={null}
          onChange={(g, s) => g && void updateProfile({ group_code: g, subgroup: s })}
        />
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">My week</h1>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-sm text-slate-500 dark:text-slate-400">
            <Badge tone="indigo">
              {profile.group_code}
              {profile.subgroup ? ` · ${profile.subgroup}` : ""}
            </Badge>
            <span>
              {stats.count} classes
              {stats.swaps > 0 && ` · ${stats.swaps} swapped`}
              {stats.extras > 0 && ` · ${stats.extras} extra`}
            </span>
            {current && (
              <span className="text-slate-400">
                · Week {current.number} is {current.week === "odd" ? "odd (impar)" : "even (par)"}
              </span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Segmented
            label="Week type"
            value={week}
            onChange={setWeek}
            options={[
              {
                value: "odd",
                label: (
                  <span>
                    Odd <span className="text-xs opacity-60">impar</span>
                    {current?.week === "odd" && <Dot />}
                  </span>
                ),
              },
              {
                value: "even",
                label: (
                  <span>
                    Even <span className="text-xs opacity-60">par</span>
                    {current?.week === "even" && <Dot />}
                  </span>
                ),
              },
            ]}
            className="w-full sm:w-auto"
          />
          {loading && <Spinner className="size-4" />}
        </div>
      </div>

      {stats.conflicts > 0 && (
        <div className="flex items-start gap-2 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-800 ring-1 ring-rose-200 dark:bg-rose-500/10 dark:text-rose-200 dark:ring-rose-500/30">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          {stats.conflicts} classes overlap this week. Tap one to swap or remove it.
        </div>
      )}

      {data && data.stale_overrides.length > 0 && (
        <div className="flex flex-col gap-2 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200 sm:flex-row sm:items-center sm:justify-between dark:bg-amber-500/10 dark:text-amber-200 dark:ring-amber-500/30">
          <span className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            {data.stale_overrides.length} of your changes no longer match the current timetable.
          </span>
          <Button size="sm" onClick={goSettings}>
            Review
          </Button>
        </div>
      )}

      {data ? (
        <Timetable
          items={data.items}
          slots={meta.slots}
          week={week}
          isCurrentWeek={!current || current.week === week}
          onOpenItem={setOpenItem}
          onOpenSlot={setOpenSlot}
        />
      ) : (
        <div className="flex justify-center py-20">
          <Spinner />
        </div>
      )}

      <Legend />

      <ClassSheet item={openItem} onClose={() => setOpenItem(null)} />
      <SlotSheet slot={openSlot} onClose={() => setOpenSlot(null)} />
    </div>
  );
}

function Dot() {
  return <span className="ml-1.5 inline-block size-1.5 rounded-full bg-indigo-500 align-middle" title="Current week" />;
}

function Legend() {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-1 text-xs text-slate-500 dark:text-slate-400">
      {(["C", "S", "L", "P"] as const).map((k) => (
        <span key={k} className="flex items-center gap-1.5">
          <span className={cx("size-2 rounded-full", KIND[k].dot)} />
          {KIND[k].label} <span className="text-slate-400 dark:text-slate-500">({KIND[k].short})</span>
        </span>
      ))}
      <span className="hidden sm:inline">· Tap a class for alternatives, or an empty slot to find one.</span>
    </div>
  );
}
