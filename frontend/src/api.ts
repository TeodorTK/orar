export type Week = "odd" | "even";
export type Theme = "system" | "light" | "dark";
export type Kind = "C" | "L" | "P" | "S" | "O";

export interface ScheduleInfo {
  id: number;
  name: string;
  filename: string;
  uploaded_at: string;
  is_active: boolean;
  stats: {
    sessions: number;
    groups: number;
    courses: number;
    slots: [string, string][];
    sheets: string[];
    warnings: string[];
    sha256?: string;
    source_url?: string;
    /** Comparison with the previously active file (tracked groups only) */
    revision?: { previous_id: number | null; previous_name?: string; changes: ScheduleChange[]; profiles_reset: number };
  };
}

/** One class occurrence in a revision diff. `week` is "both" when it is every week. */
export interface ChangeEntry {
  group: string;
  subgroup: string;
  day: number;
  start: string;
  room: string;
  professor: string;
  week: Week | "both";
}

/** A course + activity type whose classes differ between two timetable revisions. */
export interface ScheduleChange {
  course: string;
  kind: Kind;
  kind_label: string;
  status: "changed" | "added" | "removed";
  removed: ChangeEntry[];
  added: ChangeEntry[];
}

export interface AppNotification {
  id: number;
  kind: "schedule_update";
  title: string;
  read: boolean;
  created_at: string;
  data: {
    schedule_id: number;
    schedule_name: string;
    previous_name: string;
    changes: ScheduleChange[];
    /** What was removed from this profile because the courses changed */
    reset: { overrides: number; mandatory: number };
  };
}

export interface CheckStatus {
  at: string | null;
  status: "never" | "running" | "imported" | "unchanged" | "error";
  message: string;
  enabled: boolean;
  interval_hours: number;
  page_url: string;
  file_url?: string | null;
  schedule_id?: number | null;
}

export interface WeekInfo {
  date: string;
  week_start: string;
  week_end: string;
  parity: Week;
  days: string[];
}

export interface CalendarInfo {
  timezone: string;
  anchor_date: string;
  anchor_parity: Week;
  today: string;
  current: WeekInfo;
}

export interface Meta {
  calendar: CalendarInfo;
  schedule: ScheduleInfo | null;
  upload_protected: boolean;
  max_upload_mb: number;
  slots: { index: number; start: string; end: string }[];
  days: number[];
  groups: { code: string; year: string; specialization: string; subgroups: string[] }[];
  courses: { course: string; kinds: Kind[]; groups: string[] }[];
}

export interface Profile {
  id: number;
  name: string;
  group_code: string | null;
  subgroup: string | null;
  theme: Theme;
  locked: string[];
  /** Session keys of activities marked "prezență obligatorie" */
  mandatory: string[];
  created_at: string;
  updated_at: string;
  override_count: number;
  /** Moved/added classes marked mandatory (a both-weeks pair counts once) */
  mandatory_changes: number;
  cleared_overrides?: number;
}

export interface Offering {
  id: number;
  key: string;
  week: Week;
  day: number;
  slot: number;
  start: string;
  end: string;
  course: string;
  kind: Kind;
  room: string;
  professor: string;
  group_code: string;
  subgroup: string;
  audience: { group: string; subgroups: string[] }[];
  every_week: boolean;
}

export interface AnnotatedOffering extends Offering {
  native: boolean;
  locked: boolean;
  /** One of the student's own classes, marked mandatory */
  mandatory: boolean;
  /** Mandatory activities this class overlaps — it can't be added */
  blocked_by: Offering[];
  conflicts: Offering[];
  added_override_id: number | null;
}

export type ItemStatus = "native" | "moved" | "swap" | "extra";

export interface TimetableItem {
  session: Offering;
  status: ItemStatus;
  locked: boolean;
  /** Marked "prezență obligatorie" (own class, or a moved/added class locked in place) */
  mandatory?: boolean;
  /** On a moved-away class: the swap that replaced it is locked in place */
  swap_mandatory?: boolean;
  conflict?: boolean;
  override_id?: number;
  moved_to?: Offering;
  replaces?: Offering;
}

export interface OverrideInfo {
  id: number;
  action: "swap" | "extra";
  stale: boolean;
  mandatory: boolean;
  source_week: Week | null;
  target_week: Week;
  source: Offering | null;
  target: Offering | null;
  source_key: string | null;
  target_key: string;
  created_at: string | null;
}

/** A class marked "prezență obligatorie": an own class (by key) or a locked-in change. */
export interface MandatoryEntry {
  key: string;
  /** null when the class is no longer in the timetable */
  session: Offering | null;
  /** set for moved/added classes — the change that carries the mark */
  override_id: number | null;
  action: "swap" | "extra" | null;
  replaces?: Offering | null;
}

export interface Timetable {
  schedule_id: number;
  calendar: WeekInfo;
  week: Week;
  items: TimetableItem[];
  stale_overrides: OverrideInfo[];
}

export interface SearchResult {
  total: number;
  truncated: boolean;
  results: AnnotatedOffering[];
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

const TOKEN_KEY = "orar.uploadToken";

export function getUploadToken(): string {
  try {
    return localStorage.getItem(TOKEN_KEY) ?? "";
  } catch {
    return "";
  }
}
export function setUploadToken(token: string) {
  try {
    localStorage.setItem(TOKEN_KEY, token);
  } catch {
    /* storage unavailable */
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData)) headers.set("Content-Type", "application/json");
  const token = getUploadToken();
  if (token && path.startsWith("/api/schedules")) headers.set("X-Upload-Token", token);

  let res: Response;
  try {
    res = await fetch(path, { ...init, headers });
  } catch {
    throw new ApiError(0, "network", "Serverul nu poate fi accesat. Verifică conexiunea la internet.");
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const d = data?.detail;
    const message =
      typeof d === "string"
        ? d
        : Array.isArray(d)
          ? "Datele introduse nu sunt valide."
          : (d?.message ?? `Cererea a eșuat (${res.status})`);
    throw new ApiError(res.status, d?.code ?? "error", message);
  }
  return data as T;
}

const json = (body: unknown) => JSON.stringify(body);

function qs(params: Record<string, string | number | boolean | null | undefined>) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : "";
}

export const api = {
  meta: () => request<Meta>("/api/meta"),

  schedules: () => request<ScheduleInfo[]>("/api/schedules"),
  uploadSchedule: (file: File, name?: string) => {
    const fd = new FormData();
    fd.append("file", file);
    if (name) fd.append("name", name);
    return request<ScheduleInfo>("/api/schedules", { method: "POST", body: fd });
  },
  activateSchedule: (id: number) => request<ScheduleInfo>(`/api/schedules/${id}/activate`, { method: "POST" }),
  deleteSchedule: (id: number) => request<void>(`/api/schedules/${id}`, { method: "DELETE" }),
  checkStatus: () => request<CheckStatus>("/api/schedules/check"),
  /** Checks the faculty website now and imports the timetable if it is new. */
  runCheck: () => request<CheckStatus>("/api/schedules/check", { method: "POST" }),

  notifications: (id: number, unread = false) =>
    request<AppNotification[]>(`/api/profiles/${id}/notifications${qs({ unread: unread || undefined })}`),
  readNotifications: (id: number) => request<void>(`/api/profiles/${id}/notifications/read`, { method: "POST" }),

  profiles: () => request<Profile[]>("/api/profiles"),
  createProfile: (body: Partial<Profile> & { name: string }) =>
    request<Profile>("/api/profiles", { method: "POST", body: json(body) }),
  updateProfile: (id: number, body: Partial<Profile>) =>
    request<Profile>(`/api/profiles/${id}`, { method: "PATCH", body: json(body) }),
  deleteProfile: (id: number) => request<void>(`/api/profiles/${id}`, { method: "DELETE" }),

  /** Timetable for the calendar week containing `date` (YYYY-MM-DD); parity is derived server-side. */
  timetable: (id: number, date: string) => request<Timetable>(`/api/profiles/${id}/timetable${qs({ date })}`),
  alternatives: (id: number, sessionId: number) =>
    request<{ source: Offering; locked: boolean; alternatives: AnnotatedOffering[] }>(
      `/api/profiles/${id}/alternatives/${sessionId}`,
    ),
  mandatory: (id: number) => request<MandatoryEntry[]>(`/api/profiles/${id}/mandatory`),
  markMandatory: (id: number, sessionId: number) =>
    request<Profile>(`/api/profiles/${id}/mandatory`, { method: "POST", body: json({ session_id: sessionId }) }),
  unmarkMandatory: (id: number, by: { session_id: number } | { key: string } | { override_id: number }) =>
    request<Profile>(`/api/profiles/${id}/mandatory${qs(by)}`, { method: "DELETE" }),
  overrides: (id: number) => request<OverrideInfo[]>(`/api/profiles/${id}/overrides`),
  addOverride: (
    id: number,
    body: { action: "swap" | "extra"; target_id: number; source_id?: number; both_weeks?: boolean; force?: boolean },
  ) => request<{ created: number[] }>(`/api/profiles/${id}/overrides`, { method: "POST", body: json(body) }),
  removeOverride: (id: number, overrideId: number) =>
    request<void>(`/api/profiles/${id}/overrides/${overrideId}`, { method: "DELETE" }),
  /** Removes every change except those marked mandatory. */
  clearOverrides: (id: number) =>
    request<{ removed: number; kept: number }>(`/api/profiles/${id}/overrides`, { method: "DELETE" }),

  search: (params: {
    profile_id?: number;
    week?: Week;
    day?: number;
    start?: string;
    kind?: string;
    group?: string;
    q?: string;
    include_native?: boolean;
  }) => request<SearchResult>(`/api/classes${qs(params)}`),
};
