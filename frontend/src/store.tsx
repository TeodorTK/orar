import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, ApiError, type Meta, type Profile, type Theme } from "./api";

type ToastKind = "success" | "error" | "info";
export interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
}

interface AppState {
  meta: Meta | null;
  profiles: Profile[];
  profile: Profile | null;
  loading: boolean;
  error: string | null;
  /** bumps whenever the schedule or overrides change, so views refetch */
  version: number;
  theme: Theme;
  toasts: Toast[];
  selectProfile: (id: number | null) => void;
  refreshMeta: () => Promise<void>;
  refreshProfiles: () => Promise<Profile[]>;
  updateProfile: (patch: Partial<Profile>) => Promise<Profile | null>;
  setTheme: (theme: Theme) => void;
  bump: () => void;
  toast: (message: string, kind?: ToastKind) => void;
  dismissToast: (id: number) => void;
}

const Ctx = createContext<AppState | null>(null);

const ACTIVE_KEY = "orar.activeProfile";
const THEME_KEY = "orar.theme";

function load(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function save(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* storage unavailable (private mode) */
  }
}

function applyTheme(theme: Theme) {
  const dark = theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
  save(THEME_KEY, theme);
}

let toastSeq = 0;

export function AppProvider({ children }: { children: ReactNode }) {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [activeId, setActiveId] = useState<number | null>(() => Number(load(ACTIVE_KEY)) || null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [localTheme, setLocalTheme] = useState<Theme>(() => (load(THEME_KEY) as Theme) || "system");
  const [toasts, setToasts] = useState<Toast[]>([]);

  const profile = profiles.find((p) => p.id === activeId) ?? null;
  const theme = profile?.theme ?? localTheme;

  const toast = useCallback((message: string, kind: ToastKind = "success") => {
    const id = ++toastSeq;
    setToasts((t) => [...t.slice(-2), { id, kind, message }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === "error" ? 6000 : 3500);
  }, []);
  const dismissToast = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const refreshMeta = useCallback(async () => {
    setMeta(await api.meta());
  }, []);

  const refreshProfiles = useCallback(async () => {
    const list = await api.profiles();
    setProfiles(list);
    return list;
  }, []);

  const selectProfile = useCallback((id: number | null) => {
    setActiveId(id);
    save(ACTIVE_KEY, id === null ? null : String(id));
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const [, list] = await Promise.all([refreshMeta(), refreshProfiles()]);
        if (!list.some((p) => p.id === Number(load(ACTIVE_KEY)))) selectProfile(list[0]?.id ?? null);
      } catch (e) {
        setError(e instanceof ApiError ? e.message : "Încărcarea a eșuat");
      } finally {
        setLoading(false);
      }
    })();
  }, [refreshMeta, refreshProfiles, selectProfile]);

  // Theme: apply now and follow OS changes while in "system" mode.
  useEffect(() => {
    applyTheme(theme);
    if (theme !== "system") return;
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyTheme("system");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [theme]);

  const updateProfile = useCallback(
    async (patch: Partial<Profile>) => {
      if (!profile) return null;
      // optimistic update for snappy toggles
      setProfiles((list) => list.map((p) => (p.id === profile.id ? { ...p, ...patch } : p)));
      try {
        const updated = await api.updateProfile(profile.id, patch);
        setProfiles((list) => list.map((p) => (p.id === updated.id ? updated : p)));
        setVersion((v) => v + 1);
        return updated;
      } catch (e) {
        await refreshProfiles();
        toast(e instanceof Error ? e.message : "Modificarea nu a putut fi salvată", "error");
        return null;
      }
    },
    [profile, refreshProfiles, toast],
  );

  const setTheme = useCallback(
    (t: Theme) => {
      setLocalTheme(t);
      if (profile) void updateProfile({ theme: t });
    },
    [profile, updateProfile],
  );

  const bump = useCallback(() => setVersion((v) => v + 1), []);

  const value = useMemo<AppState>(
    () => ({
      meta,
      profiles,
      profile,
      loading,
      error,
      version,
      theme,
      toasts,
      selectProfile,
      refreshMeta,
      refreshProfiles,
      updateProfile,
      setTheme,
      bump,
      toast,
      dismissToast,
    }),
    [meta, profiles, profile, loading, error, version, theme, toasts, selectProfile, refreshMeta, refreshProfiles, updateProfile, setTheme, bump, toast, dismissToast],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useApp must be used inside <AppProvider>");
  return ctx;
}
