import { FileSpreadsheet, KeyRound, Upload } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { api, ApiError, getUploadToken, setUploadToken } from "../api";
import { cx } from "../lib/format";
import { useApp } from "../store";
import { Button, inputClass, Segmented } from "./ui";

export function GroupPicker({
  group,
  subgroup,
  onChange,
}: {
  group: string | null;
  subgroup: string | null;
  onChange: (group: string | null, subgroup: string | null) => void;
}) {
  const { meta } = useApp();
  const groups = meta?.groups ?? [];
  const current = groups.find((g) => g.code === group);
  const subgroups = current?.subgroups ?? [];

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="block">
        <span className="mb-1.5 block text-sm font-medium">Group</span>
        <select
          value={group ?? ""}
          onChange={(e) => {
            const g = groups.find((x) => x.code === e.target.value);
            onChange(g?.code ?? null, g?.subgroups.includes(subgroup ?? "") ? subgroup : (g?.subgroups[0] ?? null));
          }}
          className={inputClass}
        >
          <option value="">Select your group…</option>
          {groups.map((g) => (
            <option key={g.code} value={g.code}>
              {g.code}
              {g.specialization ? ` · ${g.specialization}` : ""}
              {g.year ? ` · year ${g.year}` : ""}
            </option>
          ))}
        </select>
      </label>
      <div>
        <span className="mb-1.5 block text-sm font-medium">Subgroup</span>
        {subgroups.length ? (
          <Segmented
            label="Subgroup"
            value={subgroup ?? ""}
            onChange={(v) => onChange(group, v || null)}
            options={[...subgroups.map((s) => ({ value: s, label: s })), { value: "", label: "All" }]}
            className="w-full"
          />
        ) : (
          <p className="py-2 text-sm text-slate-400">{group ? "No subgroups" : "Pick a group first"}</p>
        )}
      </div>
    </div>
  );
}

export function CreateProfileForm({ onCreated, compact }: { onCreated?: () => void; compact?: boolean }) {
  const { refreshProfiles, selectProfile, toast, theme } = useApp();
  const [name, setName] = useState("");
  const [group, setGroup] = useState<string | null>(null);
  const [subgroup, setSubgroup] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      const p = await api.createProfile({ name: name.trim(), group_code: group, subgroup, theme });
      await refreshProfiles();
      selectProfile(p.id);
      toast(`Profile “${p.name}” created`);
      setName("");
      onCreated?.();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not create profile", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <label className="block">
        <span className="mb-1.5 block text-sm font-medium">Your name</span>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Andrei"
          maxLength={80}
          required
          autoFocus={!compact}
          className={inputClass}
        />
      </label>
      <GroupPicker
        group={group}
        subgroup={subgroup}
        onChange={(g, s) => {
          setGroup(g);
          setSubgroup(s);
        }}
      />
      <Button type="submit" variant="primary" loading={saving} disabled={!name.trim()} className="w-full sm:w-auto">
        Create profile
      </Button>
    </form>
  );
}

export function UploadCard({ onUploaded }: { onUploaded?: () => void }) {
  const { meta, refreshMeta, toast, bump } = useApp();
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [token, setToken] = useState(getUploadToken);
  const [needsToken, setNeedsToken] = useState(false);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    if (!/\.xls[xm]$/i.test(file.name)) {
      setError("Please choose an Excel .xlsx file.");
      return;
    }
    if (meta && file.size > meta.max_upload_mb * 1024 * 1024) {
      setError(`File is larger than ${meta.max_upload_mb} MB.`);
      return;
    }
    setBusy(true);
    try {
      const s = await api.uploadSchedule(file);
      await refreshMeta();
      bump();
      toast(`Imported ${s.stats.sessions} class slots across ${s.stats.groups} groups`);
      if (s.stats.warnings.length) toast(`${s.stats.warnings.length} parser warning(s) — see Settings`, "info");
      onUploaded?.();
    } catch (e) {
      if (e instanceof ApiError && e.code === "bad_token") setNeedsToken(true);
      setError(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };

  const showToken = needsToken || (meta?.upload_protected ?? false);

  return (
    <div className="space-y-3">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          void upload(e.dataTransfer.files[0]);
        }}
        onClick={() => input.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && input.current?.click()}
        className={cx(
          "flex cursor-pointer flex-col items-center rounded-2xl border-2 border-dashed px-6 py-8 text-center transition focus-visible:outline-2 focus-visible:outline-indigo-500",
          drag
            ? "border-indigo-400 bg-indigo-50 dark:bg-indigo-500/10"
            : "border-slate-200 hover:border-indigo-300 hover:bg-slate-50 dark:border-white/10 dark:hover:bg-white/[0.03]",
        )}
      >
        <div className="mb-3 rounded-xl bg-emerald-50 p-2.5 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400">
          {busy ? <Upload className="size-6 animate-bounce" /> : <FileSpreadsheet className="size-6" />}
        </div>
        <div className="text-sm font-medium">{busy ? "Importing…" : "Drop the IESC timetable here"}</div>
        <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          or click to choose an .xlsx file (max {meta?.max_upload_mb ?? 5} MB)
        </div>
        <input
          ref={input}
          type="file"
          accept=".xlsx,.xlsm,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="hidden"
          onChange={(e) => void upload(e.target.files?.[0])}
        />
      </div>
      {showToken && (
        <label className="flex items-center gap-2">
          <KeyRound className="size-4 shrink-0 text-slate-400" />
          <input
            type="password"
            value={token}
            onChange={(e) => {
              setToken(e.target.value);
              setUploadToken(e.target.value);
            }}
            placeholder="Upload token (set by the admin)"
            className={inputClass}
            autoComplete="off"
          />
        </label>
      )}
      {error && (
        <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">
          {error}
        </p>
      )}
    </div>
  );
}
