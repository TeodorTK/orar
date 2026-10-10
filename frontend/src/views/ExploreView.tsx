import { Plus, Search, SearchX } from "lucide-react";
import { useEffect, useState } from "react";
import { api, type SearchResult, type Week } from "../api";
import { OfferingRow } from "../components/classes";
import { useOverrideAction } from "../components/sheets";
import { Badge, Button, EmptyState, inputClass, Segmented, Spinner } from "../components/ui";
import { audienceLabel, DAYS, DAYS_SHORT, KIND, plural } from "../lib/format";
import { useApp } from "../store";

export function ExploreView() {
  const { meta, profile, version } = useApp();
  const addOverride = useOverrideAction();
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [week, setWeek] = useState<"" | Week>("");
  const [day, setDay] = useState<string>("");
  const [kind, setKind] = useState<string>("");
  const [group, setGroup] = useState("");
  const [includeMine, setIncludeMine] = useState(false);
  const [data, setData] = useState<SearchResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    if (!meta?.schedule) return;
    let cancelled = false;
    setLoading(true);
    api
      .search({
        profile_id: profile?.id,
        q: debounced,
        week: week || undefined,
        day: day === "" ? undefined : Number(day),
        kind: kind || undefined,
        group: group || undefined,
        include_native: includeMine,
      })
      .then((r) => !cancelled && setData(r))
      .catch(() => !cancelled && setData({ total: 0, truncated: false, results: [] }))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [meta?.schedule, profile?.id, debounced, week, day, kind, group, includeMine, version]);

  if (!meta?.schedule) {
    return <EmptyState icon={SearchX} title="Niciun orar încărcat" />;
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Explorează orele</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Găsește ore la alte grupe pentru ore suplimentare sau recuperări. Ca să muți una dintre orele tale, apas-o în{" "}
          <i>Orarul meu</i>.
        </p>
      </div>

      <div className="space-y-3 rounded-2xl bg-white p-3 ring-1 ring-slate-200/80 sm:p-4 dark:bg-white/[0.02] dark:ring-white/10">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Materie, profesor, sală sau grupă…"
            className={`${inputClass} pl-9`}
            type="search"
            aria-label="Caută ore"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Segmented
            label="Săptămână"
            value={week}
            onChange={setWeek}
            options={[
              { value: "", label: "Oricare" },
              { value: "odd", label: "Impară" },
              { value: "even", label: "Pară" },
            ]}
          />
          <select value={day} onChange={(e) => setDay(e.target.value)} className={`${inputClass} w-auto`} aria-label="Zi">
            <option value="">Orice zi</option>
            {meta.days.map((d) => (
              <option key={d} value={d}>
                {DAYS[d]}
              </option>
            ))}
          </select>
          <select value={kind} onChange={(e) => setKind(e.target.value)} className={`${inputClass} w-auto`} aria-label="Tip">
            <option value="">Orice tip</option>
            {(["C", "S", "L", "P"] as const).map((k) => (
              <option key={k} value={k}>
                {KIND[k].label}
              </option>
            ))}
          </select>
          <select value={group} onChange={(e) => setGroup(e.target.value)} className={`${inputClass} w-auto`} aria-label="Grupă">
            <option value="">Orice grupă</option>
            {meta.groups.map((g) => (
              <option key={g.code} value={g.code}>
                {g.code}
              </option>
            ))}
          </select>
          {profile && (
            <label className="flex items-center gap-2 px-1 text-sm text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={includeMine}
                onChange={(e) => setIncludeMine(e.target.checked)}
                className="size-4 rounded accent-indigo-600"
              />
              Arată și orele mele
            </label>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between px-1 text-xs text-slate-500 dark:text-slate-400">
        <span>
          {data ? plural(data.total, "rezultat", "rezultate") : " "}
          {data?.truncated && " (se afișează primele 300)"}
        </span>
        {loading && <Spinner className="size-4" />}
      </div>

      {data && data.results.length === 0 ? (
        <EmptyState icon={SearchX} title="Nicio oră găsită">
          Încearcă altă căutare sau renunță la unele filtre.
        </EmptyState>
      ) : (
        <div className="grid gap-2 md:grid-cols-2">
          {data?.results.map((r) => (
            <OfferingRow
              key={r.id}
              o={r}
              actions={
                !profile ? null : r.native ? (
                  <Badge tone="indigo">Ora ta</Badge>
                ) : r.added_override_id ? null : r.locked ? (
                  <span className="text-xs text-amber-600 dark:text-amber-400">Blocată la grupa ta</span>
                ) : (
                  <Button
                    size="sm"
                    variant="primary"
                    loading={busy === r.id}
                    onClick={async () => {
                      setBusy(r.id);
                      await addOverride(
                        { action: "extra", target_id: r.id },
                        `Ai adăugat ${r.course} (${DAYS_SHORT[r.day]}) cu ${audienceLabel(r)}`,
                      );
                      setBusy(null);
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
    </div>
  );
}
