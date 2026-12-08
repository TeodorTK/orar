import { CalendarDays, Compass, Settings as SettingsIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Spinner, Toasts } from "./components/ui";
import { ScheduleUpdateNotice } from "./components/updates";
import { cx } from "./lib/format";
import { useApp } from "./store";
import { ExploreView } from "./views/ExploreView";
import { ScheduleView } from "./views/ScheduleView";
import { SettingsView } from "./views/SettingsView";

type Route = "schedule" | "explore" | "settings";

const NAV: { route: Route; label: string; icon: typeof CalendarDays }[] = [
  { route: "schedule", label: "Orarul meu", icon: CalendarDays },
  { route: "explore", label: "Explorează", icon: Compass },
  { route: "settings", label: "Setări", icon: SettingsIcon },
];

function routeFromHash(): Route {
  const h = window.location.hash.replace(/^#\/?/, "");
  return h === "explore" || h === "settings" ? h : "schedule";
}

export default function App() {
  const { loading, error, profile } = useApp();
  const [route, setRoute] = useState<Route>(routeFromHash);

  useEffect(() => {
    const onHash = () => setRoute(routeFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const go = (r: Route) => {
    window.location.hash = r === "schedule" ? "/" : `/${r}`;
    window.scrollTo({ top: 0 });
  };

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-40 border-b border-slate-200/70 bg-slate-50/80 backdrop-blur-lg dark:border-white/5 dark:bg-[#0b0f17]/80">
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-6 px-4 sm:px-6">
          <a href="#/" className="flex items-center gap-2 font-semibold tracking-tight">
            <img src="/favicon.svg" alt="" className="size-7" />
            Orar <span className="text-slate-400 dark:text-slate-500">IESC</span>
          </a>
          <nav className="hidden items-center gap-1 md:flex" aria-label="Navigare principală">
            {NAV.map(({ route: r, label, icon: Icon }) => (
              <button
                key={r}
                onClick={() => go(r)}
                aria-current={route === r ? "page" : undefined}
                className={cx(
                  "flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium transition",
                  route === r
                    ? "bg-white text-slate-900 shadow-sm ring-1 ring-slate-200 dark:bg-white/10 dark:text-white dark:ring-white/10"
                    : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white",
                )}
              >
                <Icon className="size-4" />
                {label}
              </button>
            ))}
          </nav>
          {profile && (
            <button
              onClick={() => go("settings")}
              className="ml-auto flex items-center gap-2 rounded-full py-1 pr-3 pl-1 text-sm ring-1 ring-slate-200 transition hover:bg-white dark:ring-white/10 dark:hover:bg-white/5"
              title="Schimbă profilul din Setări"
            >
              <span className="flex size-6 items-center justify-center rounded-full bg-indigo-600 text-xs font-semibold text-white">
                {profile.name.slice(0, 1).toUpperCase()}
              </span>
              <span className="max-w-[8rem] truncate font-medium">{profile.name}</span>
            </button>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 pt-5 pb-28 sm:px-6 md:pb-12">
        {loading ? (
          <div className="flex justify-center py-24">
            <Spinner />
          </div>
        ) : error ? (
          <div className="mx-auto max-w-md rounded-2xl bg-rose-50 p-6 text-center text-rose-800 dark:bg-rose-500/10 dark:text-rose-200">
            <p className="font-medium">Aplicația nu a putut fi încărcată</p>
            <p className="mt-1 text-sm">{error}</p>
          </div>
        ) : route === "explore" ? (
          <ExploreView />
        ) : route === "settings" ? (
          <SettingsView />
        ) : (
          <ScheduleView goSettings={() => go("settings")} />
        )}
      </main>

      <nav
        aria-label="Navigare principală"
        className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-slate-200/70 bg-white/90 backdrop-blur-lg md:hidden dark:border-white/10 dark:bg-[#0f1420]/90"
      >
        <div className="mx-auto flex max-w-md">
          {NAV.map(({ route: r, label, icon: Icon }) => (
            <button
              key={r}
              onClick={() => go(r)}
              aria-current={route === r ? "page" : undefined}
              className={cx(
                "flex flex-1 flex-col items-center gap-0.5 pt-2 pb-1 text-[11px] font-medium transition",
                route === r ? "text-indigo-600 dark:text-indigo-400" : "text-slate-500 dark:text-slate-400",
              )}
            >
              <Icon className="size-5" />
              {label}
            </button>
          ))}
        </div>
      </nav>

      {!loading && !error && <ScheduleUpdateNotice />}
      <Toasts />
    </div>
  );
}
