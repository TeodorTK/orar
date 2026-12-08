"""Schedule logic: indexing, effective timetables, cross-scheduling and conflicts.

Stored schedules are immutable, so each one is loaded once into an in-memory
``ScheduleIndex`` and all queries are answered from there.
"""

from __future__ import annotations

import threading
from collections import defaultdict
from dataclasses import dataclass, field
from typing import Iterable

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from .models import ClassSession, Override, Profile, Schedule
from .parser import ParsedSchedule, norm

WEEKS = ("odd", "even")
_KIND_RO = {"C": "curs", "S": "seminar", "L": "laborator", "P": "proiect", "O": "altele"}
_DAYS_RO = ["luni", "marți", "miercuri", "joi", "vineri", "sâmbătă", "duminică"]


def other_week(week: str) -> str:
    return "even" if week == "odd" else "odd"


def lock_key(course: str, kind: str) -> str:
    return f"{course}|{kind}"


@dataclass(frozen=True)
class S:
    """Immutable, detached copy of a ClassSession row."""

    id: int
    day: int
    slot: int
    start: str
    end: str
    week: str
    year: str
    specialization: str
    group_code: str
    subgroup: str
    course: str
    kind: str
    room: str
    professor: str
    key: str

    @property
    def phys(self) -> tuple:
        """Identity of the *physical* class: the same lecture shared by several
        groups/subgroups is stored once per audience row but is one class."""
        return (self.week, self.day, self.start, self.course, self.kind, self.room, self.professor)

    def overlaps(self, other: "S") -> bool:
        return self.week == other.week and self.day == other.day and self.start < other.end and other.start < self.end


@dataclass
class ScheduleIndex:
    schedule_id: int
    sessions: list[S]
    slots: list[tuple[str, str]]
    by_id: dict[int, S] = field(default_factory=dict)
    by_key_week: dict[tuple[str, str], S] = field(default_factory=dict)
    by_phys: dict[tuple, list[S]] = field(default_factory=lambda: defaultdict(list))

    def __post_init__(self) -> None:
        for s in self.sessions:
            self.by_id[s.id] = s
            self.by_key_week.setdefault((s.key, s.week), s)
            self.by_phys[s.phys].append(s)

    # ---- profile helpers -------------------------------------------------

    def natives(self, profile: Profile, week: str | None = None) -> list[S]:
        if not profile.group_code:
            return []
        out = []
        for s in self.sessions:
            if s.group_code != profile.group_code:
                continue
            if profile.subgroup and s.subgroup not in (profile.subgroup, ""):
                continue
            if week and s.week != week:
                continue
            out.append(s)
        return _dedupe_phys(out)

    def offering(self, s: S) -> dict:
        """Serialize a session as a physical class with its whole audience."""
        members = self.by_phys[s.phys]
        audience: dict[str, list[str]] = {}
        for m in members:
            subs = audience.setdefault(m.group_code, [])
            if m.subgroup and m.subgroup not in subs:
                subs.append(m.subgroup)
        # Weekly only if the same audience has it in the other parity too — the same
        # room/slot can alternate between subgroups (A in odd weeks, B in even weeks).
        every_week = (s.key, other_week(s.week)) in self.by_key_week
        return {
            "id": s.id,
            "key": s.key,
            "week": s.week,
            "day": s.day,
            "slot": s.slot,
            "start": s.start,
            "end": s.end,
            "course": s.course,
            "kind": s.kind,
            "room": s.room,
            "professor": s.professor,
            "group_code": s.group_code,
            "subgroup": s.subgroup,
            "audience": [{"group": g, "subgroups": sorted(subs)} for g, subs in sorted(audience.items())],
            "every_week": every_week,
        }


def _dedupe_phys(sessions: Iterable[S]) -> list[S]:
    seen, out = set(), []
    for s in sorted(sessions, key=lambda x: (x.day, x.start, x.subgroup)):
        if s.phys not in seen:
            seen.add(s.phys)
            out.append(s)
    return out


# ---- index cache -----------------------------------------------------------

_cache: dict[int, ScheduleIndex] = {}
_cache_lock = threading.Lock()


def get_index(db: Session, schedule: Schedule) -> ScheduleIndex:
    with _cache_lock:
        idx = _cache.get(schedule.id)
    if idx is not None:
        return idx
    rows = db.execute(select(ClassSession).where(ClassSession.schedule_id == schedule.id)).scalars().all()
    sessions = [
        S(
            id=r.id, day=r.day, slot=r.slot, start=r.start, end=r.end, week=r.week, year=r.year,
            specialization=r.specialization, group_code=r.group_code, subgroup=r.subgroup,
            course=r.course, kind=r.kind, room=r.room, professor=r.professor, key=r.key,
        )  # fmt: skip
        for r in rows
    ]
    slots = [tuple(x) for x in (schedule.stats or {}).get("slots", [])] or sorted({(s.start, s.end) for s in sessions})
    idx = ScheduleIndex(schedule_id=schedule.id, sessions=sessions, slots=slots)
    with _cache_lock:
        _cache[schedule.id] = idx
    return idx


def drop_index(schedule_id: int) -> None:
    with _cache_lock:
        _cache.pop(schedule_id, None)


def active_schedule(db: Session) -> Schedule | None:
    return db.execute(
        select(Schedule).where(Schedule.is_active.is_(True)).order_by(Schedule.id.desc())
    ).scalars().first()


# ---- storing uploads ---------------------------------------------------------


def store_schedule(db: Session, parsed: ParsedSchedule, name: str, filename: str, stored_path: str | None) -> Schedule:
    groups = sorted({s.group_code for s in parsed.sessions})
    courses = sorted({s.course for s in parsed.sessions})
    schedule = Schedule(
        name=name,
        filename=filename,
        stored_path=stored_path,
        is_active=True,
        stats={
            "sessions": len(parsed.sessions),
            "groups": len(groups),
            "courses": len(courses),
            "slots": [list(s) for s in parsed.slots],
            "sheets": parsed.sheets,
            "warnings": parsed.warnings[:50],
        },
    )
    db.execute(update(Schedule).values(is_active=False))
    db.add(schedule)
    db.flush()
    db.bulk_insert_mappings(
        ClassSession,
        [
            {
                "schedule_id": schedule.id, "day": s.day, "slot": s.slot, "start": s.start, "end": s.end,
                "week": s.week, "year": s.year, "specialization": s.specialization, "group_code": s.group_code,
                "subgroup": s.subgroup, "course": s.course, "kind": s.kind, "room": s.room,
                "professor": s.professor, "raw": s.raw, "key": s.key,
            }  # fmt: skip
            for s in parsed.sessions
        ],
    )
    db.commit()
    return schedule


# ---- meta ------------------------------------------------------------------


def build_meta(idx: ScheduleIndex) -> dict:
    groups: dict[str, dict] = {}
    courses: dict[str, dict] = {}
    for s in idx.sessions:
        g = groups.setdefault(
            s.group_code, {"code": s.group_code, "year": s.year, "specialization": s.specialization, "subgroups": set()}
        )
        if s.subgroup:
            g["subgroups"].add(s.subgroup)
        c = courses.setdefault(s.course, {"course": s.course, "kinds": set(), "groups": set()})
        c["kinds"].add(s.kind)
        c["groups"].add(s.group_code)
    kind_order = "CSLPO"
    return {
        "slots": [{"index": i, "start": a, "end": b} for i, (a, b) in enumerate(idx.slots)],
        "days": sorted({s.day for s in idx.sessions} | {0, 1, 2, 3, 4}),
        "groups": [{**g, "subgroups": sorted(g["subgroups"])} for g in sorted(groups.values(), key=lambda g: g["code"])],
        "courses": [
            {
                "course": c["course"],
                "kinds": sorted(c["kinds"], key=kind_order.index),
                "groups": sorted(c["groups"]),
            }
            for c in sorted(courses.values(), key=lambda c: norm(c["course"]))
        ],
    }


# ---- effective timetable -------------------------------------------------


class OverrideError(Exception):
    def __init__(self, status: int, code: str, message: str):
        super().__init__(message)
        self.status, self.code, self.message = status, code, message


@dataclass
class _Resolved:
    override: Override
    source: S | None
    target: S | None

    @property
    def stale(self) -> bool:
        return self.target is None or (self.override.action == "swap" and self.source is None)


def _resolve_overrides(idx: ScheduleIndex, profile: Profile) -> list[_Resolved]:
    native_phys = {s.phys for s in idx.natives(profile)}
    out = []
    for o in profile.overrides:
        target = idx.by_key_week.get((o.target_key, o.target_week))
        source = idx.by_key_week.get((o.source_key, o.source_week)) if o.source_key and o.source_week else None
        if source is not None and source.phys not in native_phys:
            source = None  # the profile changed group; this swap no longer applies
        out.append(_Resolved(o, source, target))
    return out


def _is_locked(profile: Profile, s: S) -> bool:
    return lock_key(s.course, s.kind) in set(profile.locked or [])


def _is_mandatory(idx: ScheduleIndex, profile: Profile, s: S) -> bool:
    """Marked "prezență obligatorie". Matches any audience row of the same physical
    class, so a lecture shared by both subgroups is found whichever row was marked."""
    keys = set(profile.mandatory or [])
    return bool(keys) and any(m.key in keys for m in idx.by_phys[s.phys])


def _mandatory_sessions(
    idx: ScheduleIndex, profile: Profile, week: str, resolved: list[_Resolved] | None = None
) -> list[S]:
    """Everything the student must attend in `week`: marked native classes plus
    moved/added classes whose change is marked mandatory."""
    out = [s for s in idx.natives(profile, week) if _is_mandatory(idx, profile, s)] if profile.mandatory else []
    if resolved is None:
        resolved = _resolve_overrides(idx, profile)
    out += [r.target for r in resolved if not r.stale and r.override.mandatory and r.target.week == week]
    return out


def _siblings(resolved: list[_Resolved], o: Override) -> list[_Resolved]:
    """The same change in both week types (created together with "apply to both weeks")."""
    return [
        r for r in resolved
        if (r.override.action, r.override.source_key, r.override.target_key) == (o.action, o.source_key, o.target_key)
    ]  # fmt: skip


def _describe(s: S) -> str:
    """"SD (laborator), luni 16:00" — for error messages."""
    return f"{s.course} ({_KIND_RO.get(s.kind, s.kind)}), {_DAYS_RO[s.day]} {s.start}"


def _active_sessions(idx: ScheduleIndex, profile: Profile, resolved: list[_Resolved], week: str) -> list[S]:
    """Sessions the student actually attends in the given week (after overrides)."""
    moved = {r.source.phys for r in resolved if not r.stale and r.override.action == "swap"}
    active = [s for s in idx.natives(profile, week) if s.phys not in moved]
    active += [r.target for r in resolved if not r.stale and r.target.week == week]
    return active


def timetable(idx: ScheduleIndex, profile: Profile, week: str) -> dict:
    resolved = _resolve_overrides(idx, profile)
    live = [r for r in resolved if not r.stale]
    moved = {r.source.phys: r for r in live if r.override.action == "swap"}

    items = []
    for s in idx.natives(profile, week):
        item = {
            "session": idx.offering(s),
            "status": "native",
            "locked": _is_locked(profile, s),
            "mandatory": _is_mandatory(idx, profile, s),
        }
        if s.phys in moved:
            r = moved[s.phys]
            item.update(
                status="moved",
                override_id=r.override.id,
                moved_to=idx.offering(r.target),
                swap_mandatory=bool(r.override.mandatory),
            )
        items.append(item)
    for r in live:
        if r.target.week != week:
            continue
        item = {
            "session": idx.offering(r.target),
            "status": r.override.action,  # swap | extra
            "override_id": r.override.id,
            "locked": _is_locked(profile, r.target),
            "mandatory": bool(r.override.mandatory),
        }
        if r.source is not None:
            item["replaces"] = idx.offering(r.source)
        items.append(item)

    active = [(i, idx.by_id[i["session"]["id"]]) for i in items if i["status"] != "moved"]
    for i, s in active:
        i["conflict"] = any(o is not s and o.phys != s.phys and s.overlaps(o) for _j, o in active)
    items.sort(key=lambda i: (i["session"]["day"], i["session"]["start"], i["status"] == "moved"))

    return {
        "week": week,
        "items": items,
        "stale_overrides": [serialize_override(idx, r) for r in resolved if r.stale],
    }


def serialize_override(idx: ScheduleIndex, r: _Resolved) -> dict:
    o = r.override
    return {
        "id": o.id,
        "action": o.action,
        "stale": r.stale,
        "mandatory": bool(o.mandatory),
        "source_week": o.source_week,
        "target_week": o.target_week,
        "source": idx.offering(r.source) if r.source else None,
        "target": idx.offering(r.target) if r.target else None,
        "source_key": o.source_key,
        "target_key": o.target_key,
        "created_at": o.created_at.isoformat() if o.created_at else None,
    }


def list_overrides(idx: ScheduleIndex, profile: Profile) -> list[dict]:
    return [serialize_override(idx, r) for r in _resolve_overrides(idx, profile)]


class _Ctx:
    """Per-request profile context, computed once and reused for every result."""

    def __init__(self, idx: ScheduleIndex, profile: Profile):
        self.idx, self.profile = idx, profile
        self.resolved = _resolve_overrides(idx, profile)
        self.native_phys = {n.phys for n in idx.natives(profile)}
        self.active = {w: _active_sessions(idx, profile, self.resolved, w) for w in WEEKS}
        self.added = {r.target.phys: r.override.id for r in self.resolved if not r.stale}
        self.mandatory = {w: _mandatory_sessions(idx, profile, w, self.resolved) for w in WEEKS}
        self.added_mandatory = {r.target.phys for r in self.resolved if not r.stale and r.override.mandatory}

    def annotate(self, s: S, free_phys: tuple | None = None) -> dict:
        """Offering + per-profile flags: native / locked / mandatory / conflicts / already added.

        `blocked_by` lists mandatory activities this class overlaps — adding it is refused.
        """
        conflicts = [
            self.idx.offering(a)
            for a in self.active[s.week]
            if a.phys != s.phys and a.phys != free_phys and a.overlaps(s)
        ]
        return {
            **self.idx.offering(s),
            "native": s.phys in self.native_phys,
            "locked": _is_locked(self.profile, s),
            "mandatory": (s.phys in self.native_phys and _is_mandatory(self.idx, self.profile, s))
            or s.phys in self.added_mandatory,
            "blocked_by": [
                self.idx.offering(m) for m in self.mandatory[s.week] if m.phys != s.phys and m.overlaps(s)
            ],
            "conflicts": conflicts,
            "added_override_id": self.added.get(s.phys),
        }


def alternatives(idx: ScheduleIndex, profile: Profile, session_id: int) -> dict:
    src = idx.by_id.get(session_id)
    if src is None:
        raise OverrideError(404, "not_found", "Ora nu există în orarul activ.")
    ctx = _Ctx(idx, profile)
    native_phys = ctx.native_phys
    if src.phys not in native_phys:
        raise OverrideError(400, "not_native", "Această oră nu face parte din orarul tău.")
    candidates = _dedupe_phys(
        s for s in idx.sessions if s.course == src.course and s.kind == src.kind and s.phys not in native_phys
    )
    candidates.sort(key=lambda s: (s.week != src.week, s.day, s.start, s.group_code, s.subgroup))
    return {
        "source": idx.offering(src),
        "locked": _is_locked(profile, src),
        "mandatory": _is_mandatory(idx, profile, src),
        "alternatives": [ctx.annotate(c, free_phys=src.phys) for c in candidates],
    }


def search(
    idx: ScheduleIndex,
    profile: Profile | None,
    *,
    week: str | None = None,
    day: int | None = None,
    start: str | None = None,
    kind: str | None = None,
    group: str | None = None,
    q: str | None = None,
    include_native: bool = False,
    limit: int = 300,
) -> dict:
    nq = norm(q) if q else ""
    hits = []
    for s in idx.sessions:
        if week and s.week != week:
            continue
        if day is not None and s.day != day:
            continue
        if start and s.start != start:
            continue
        if kind and s.kind != kind:
            continue
        if group and s.group_code != group:
            continue
        if nq and nq not in norm(f"{s.course} {s.professor.replace('_', ' ')} {s.room} {s.group_code}"):
            continue
        hits.append(s)
    hits = _dedupe_phys(hits)
    hits.sort(key=lambda s: (s.week, s.day, s.start, norm(s.course), s.kind))
    if profile is None:
        results = [idx.offering(s) for s in hits]
    else:
        ctx = _Ctx(idx, profile)
        results = [ctx.annotate(s) for s in hits]
        if not include_native:
            results = [r for r in results if not r["native"]]
    return {"total": len(results), "results": results[:limit], "truncated": len(results) > limit}


# ---- override mutations ----------------------------------------------------


def create_overrides(
    db: Session,
    idx: ScheduleIndex,
    profile: Profile,
    *,
    action: str,
    target_id: int,
    source_id: int | None,
    both_weeks: bool,
    force: bool,
) -> list[Override]:
    target = idx.by_id.get(target_id)
    if target is None:
        raise OverrideError(404, "not_found", "Ora selectată nu există în orarul activ.")
    native_phys = {s.phys for s in idx.natives(profile)}
    if target.phys in native_phys:
        raise OverrideError(400, "already_native", "Participi deja la această oră.")
    if _is_locked(profile, target):
        raise OverrideError(403, "locked", f"{target.course} ({_KIND_RO.get(target.kind, target.kind)}) este blocat — nu poate fi mutat la altă grupă.")

    source = None
    if action == "swap":
        source = idx.by_id.get(source_id) if source_id is not None else None
        if source is None or source.phys not in native_phys:
            raise OverrideError(400, "not_native", "Alege una dintre orele tale pentru schimb.")
        if (source.course, source.kind) != (target.course, target.kind):
            raise OverrideError(400, "mismatch", "Poți schimba doar cu aceeași materie și același tip de activitate.")
        if _is_locked(profile, source):
            raise OverrideError(403, "locked", f"{source.course} ({_KIND_RO.get(source.kind, source.kind)}) este blocat la grupa ta.")
        if _is_mandatory(idx, profile, source):
            raise OverrideError(
                403, "mandatory",
                f"{_describe(source)} are prezență obligatorie cu grupa ta — nu poate fi mutată.",
            )  # fmt: skip

    pairs: list[tuple[S | None, S]] = [(source, target)]
    if both_weeks:
        t2 = idx.by_key_week.get((target.key, other_week(target.week)))
        s2 = idx.by_key_week.get((source.key, other_week(source.week))) if source else None
        if t2 is not None and (action == "extra" or (s2 is not None and s2.phys in native_phys)):
            pairs.append((s2, t2))

    resolved = _resolve_overrides(idx, profile)
    created = []
    already = 0
    for src, tgt in pairs:
        # The same change already exists for this week type (e.g. one half of an earlier
        # "both weeks" change): keep it and only add what is missing.
        if any(
            not r.stale and r.target.phys == tgt.phys and r.override.action == action
            and r.override.source_key == (src.key if src else None)
            for r in resolved
        ):  # fmt: skip
            already += 1
            continue
        for r in resolved:
            if r.stale:
                continue
            if r.target.phys == tgt.phys:
                raise OverrideError(409, "duplicate", "Ora este deja în orarul tău.")
            if src is not None and r.source is not None and r.source.phys == src.phys:
                raise OverrideError(409, "already_moved", "Ora a fost deja schimbată. Anulează mai întâi schimbul existent.")
        # Overlapping a mandatory activity is refused outright — `force` can't override it.
        blocking = [m for m in _mandatory_sessions(idx, profile, tgt.week, resolved) if m.overlaps(tgt)]
        if blocking:
            raise OverrideError(
                409, "mandatory_conflict",
                f"Se suprapune cu {_describe(blocking[0])}, care are prezență obligatorie. Ora nu poate fi adăugată.",
            )  # fmt: skip
        if not force:
            active = _active_sessions(idx, profile, resolved, tgt.week)
            clash = [a for a in active if a.overlaps(tgt) and (src is None or a.phys != src.phys)]
            if clash:
                c = clash[0]
                raise OverrideError(
                    409, "conflict",
                    f"Se suprapune cu {c.course} ({_KIND_RO.get(c.kind, c.kind)}) în același interval. Adaugi oricum?",
                )  # fmt: skip
        o = Override(
            profile_id=profile.id,
            action=action,
            source_key=src.key if src else None,
            source_week=src.week if src else None,
            target_key=tgt.key,
            target_week=tgt.week,
        )
        db.add(o)
        created.append(o)
        profile.overrides.append(o)
        resolved.append(_Resolved(o, src, tgt))
    if not created and already:
        raise OverrideError(409, "duplicate", "Ora este deja în orarul tău.")
    db.commit()
    return created


def prune_locked_overrides(db: Session, idx: ScheduleIndex | None, profile: Profile) -> int:
    """Remove overrides that touch a course the profile has just locked."""
    if idx is None:
        return 0
    locked = set(profile.locked or [])
    removed = 0
    for r in _resolve_overrides(idx, profile):
        if r.override.mandatory:
            continue  # explicitly marked mandatory — kept until the student unmarks it
        touched = [s for s in (r.source, r.target) if s is not None]
        if any(lock_key(s.course, s.kind) in locked for s in touched):
            db.delete(r.override)
            removed += 1
    return removed


# ---- mandatory attendance (prezență obligatorie) ----------------------------------


def set_mandatory(db: Session, idx: ScheduleIndex, profile: Profile, session_id: int, on: bool) -> int:
    """Mark/unmark any class in the student's schedule as mandatory.

    * one of their own group's classes → stored by key on the profile; marking it removes
      changes that contradict it (a swap moving it away, an extra overlapping it);
    * a class moved in or added from another group → the flag is stored on that change
      (both week types when it was made for both), locking it in place.

    Returns how many changes were removed.
    """
    s = idx.by_id.get(session_id)
    if s is None:
        raise OverrideError(404, "not_found", "Ora nu există în orarul activ.")
    resolved = _resolve_overrides(idx, profile)
    live = [r for r in resolved if not r.stale]

    if s.phys in {n.phys for n in idx.natives(profile)}:
        if on:
            locked_swap = next((r for r in live if r.override.mandatory and r.source and r.source.phys == s.phys), None)
            if locked_swap:
                raise OverrideError(
                    409, "mandatory_swap",
                    f"Această oră a fost mutată la {_describe(locked_swap.target)}, iar schimbul are prezență "
                    "obligatorie. Elimină mai întâi marcajul de pe ora mutată.",
                )  # fmt: skip
            _check_no_mandatory_overlap(idx, profile, resolved, [w for w in WEEKS if (s.key, w) in idx.by_key_week], s)
        members = {m.key for m in idx.by_phys[s.phys]}
        keys = [k for k in (profile.mandatory or []) if k not in members]
        if on:
            keys.append(s.key)
        profile.mandatory = keys  # reassign so SQLAlchemy sees the JSON change
        return prune_mandatory_overrides(db, idx, profile) if on else 0

    match = next((r for r in live if r.target.phys == s.phys), None)
    if match is None:
        raise OverrideError(400, "not_in_schedule", "Doar orele din orarul tău pot fi marcate ca prezență obligatorie.")
    group = _siblings(live, match.override)
    if on:
        for r in group:
            others = [x for x in resolved if x not in group]
            _check_no_mandatory_overlap(idx, profile, others, [r.target.week], r.target)
    for r in group:
        r.override.mandatory = on
    return 0


def _check_no_mandatory_overlap(
    idx: ScheduleIndex, profile: Profile, resolved: list[_Resolved], weeks: list[str], s: S
) -> None:
    """Two mandatory classes can't be at the same time."""
    for w in weeks:
        for m in _mandatory_sessions(idx, profile, w, resolved):
            if m.phys[1:] != s.phys[1:] and m.overlaps(idx.by_key_week.get((s.key, w), s)):
                raise OverrideError(
                    409, "mandatory_conflict",
                    f"Se suprapune cu {_describe(m)}, care are deja prezență obligatorie.",
                )  # fmt: skip


def unset_mandatory_key(profile: Profile, key: str) -> bool:
    keys = list(profile.mandatory or [])
    if key not in keys:
        return False
    keys.remove(key)
    profile.mandatory = keys
    return True


def unset_mandatory_override(idx: ScheduleIndex, profile: Profile, override_id: int) -> bool:
    resolved = _resolve_overrides(idx, profile)
    o = next((r.override for r in resolved if r.override.id == override_id), None)
    if o is None or not o.mandatory:
        return False
    for r in _siblings(resolved, o):
        r.override.mandatory = False
    return True


def prune_mandatory_overrides(db: Session, idx: ScheduleIndex | None, profile: Profile) -> int:
    """Remove changes that conflict with the profile's mandatory native classes.

    Changes that are themselves marked mandatory are never removed here — `set_mandatory`
    refuses to create such a conflict in the first place.
    """
    if idx is None or not profile.mandatory:
        return 0
    natives = {w: [s for s in idx.natives(profile, w) if _is_mandatory(idx, profile, s)] for w in WEEKS}
    removed = 0
    for r in _resolve_overrides(idx, profile):
        if r.stale or r.override.mandatory:
            continue
        moves_mandatory = r.source is not None and _is_mandatory(idx, profile, r.source)
        overlaps_mandatory = any(m.overlaps(r.target) for m in natives[r.target.week])
        if moves_mandatory or overlaps_mandatory:
            profile.overrides.remove(r.override)
            db.delete(r.override)
            removed += 1
    return removed


def list_mandatory(idx: ScheduleIndex, profile: Profile) -> list[dict]:
    """Everything marked mandatory: own classes (by key) and locked-in changes (one entry
    per change, even when it exists in both week types). `session` is None when the
    class is no longer in the timetable."""
    out = []
    for key in profile.mandatory or []:
        s = idx.by_key_week.get((key, "odd")) or idx.by_key_week.get((key, "even"))
        out.append({"key": key, "session": idx.offering(s) if s else None, "override_id": None, "action": None})
    seen: set[tuple] = set()
    for r in _resolve_overrides(idx, profile):
        o = r.override
        ident = (o.action, o.source_key, o.target_key)
        if not o.mandatory or ident in seen:
            continue
        seen.add(ident)
        out.append({
            "key": o.target_key,
            "session": idx.offering(r.target) if r.target else None,
            "override_id": o.id,
            "action": o.action,
            "replaces": idx.offering(r.source) if r.source else None,
        })  # fmt: skip
    out.sort(key=lambda m: (m["session"] is None, (m["session"] or {}).get("day", 0), (m["session"] or {}).get("start", "")))
    return out
