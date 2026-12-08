"""New timetable revisions: compare with the previous one and reset only what changed.

When a new file becomes active, the classes of the tracked year/specialization
(``TARGET_YEAR`` / ``TARGET_SPECIALIZATION``) are compared course by course with the
previously active file. If a course + activity type (e.g. *SVA laborator*) moved,
changed room/professor, appeared or disappeared, every profile's saved changes
(swaps, extras) and "prezență obligatorie" marks for that course + type are removed,
and each profile gets an in-app notification listing the differences.

If nothing changed for the tracked groups, saved data is left untouched.
Only the start time is compared, so a different way of writing the end time
("10:00" vs "9:50") is not reported as a change.
"""

from __future__ import annotations

import logging
from collections import defaultdict

from sqlalchemy import select
from sqlalchemy.orm import Session

from . import config
from .models import Notification, Profile, Schedule
from .parser import ParsedSchedule, norm
from .services import S, ScheduleIndex, active_schedule, get_index, store_schedule

log = logging.getLogger("orar.revisions")

KIND_RO = {"C": "curs", "S": "seminar", "L": "laborator", "P": "proiect", "O": "altele"}


def _tracked(s: S) -> bool:
    def ok(value: str, wanted: str) -> bool:
        return not wanted or norm(value).replace(" ", "") == norm(wanted).replace(" ", "")

    return ok(s.year, config.TARGET_YEAR) and ok(s.specialization, config.TARGET_SPECIALIZATION)


def course_kind_of_key(key: str | None) -> tuple[str, str] | None:
    """Session keys are ``day|start|group|subgroup|course|kind``."""
    if not key:
        return None
    parts = key.split("|")
    if len(parts) < 6:
        return None
    return "|".join(parts[4:-1]), parts[-1]


def _occurrences(idx: ScheduleIndex) -> dict[tuple[str, str], dict[tuple, set[str]]]:
    """(course, kind) → {(group, subgroup, day, start, room, professor): {weeks}}"""
    out: dict[tuple[str, str], dict[tuple, set[str]]] = defaultdict(lambda: defaultdict(set))
    for s in idx.sessions:
        if _tracked(s):
            out[(s.course, s.kind)][(s.group_code, s.subgroup, s.day, s.start, s.room, s.professor)].add(s.week)
    return out


def _weeks_label(weeks: set[str]) -> str:
    return "both" if weeks >= {"odd", "even"} else next(iter(weeks))


def _entries(occ: dict[tuple, set[str]]) -> list[dict]:
    return [
        {"group": g, "subgroup": sg, "day": d, "start": st, "room": room, "professor": prof, "week": _weeks_label(w)}
        for (g, sg, d, st, room, prof), w in sorted(occ.items())
    ]


def compare(old: ScheduleIndex, new: ScheduleIndex) -> list[dict]:
    """Courses (+ type) of the tracked groups whose classes differ between two schedules."""
    a, b = _occurrences(old), _occurrences(new)
    changes = []
    for ck in sorted(set(a) | set(b), key=lambda x: (norm(x[0]), x[1])):
        before = {k: frozenset(v) for k, v in a.get(ck, {}).items()}
        after = {k: frozenset(v) for k, v in b.get(ck, {}).items()}
        if before == after:
            continue
        removed = {k: set(v) for k, v in before.items() if after.get(k) != v}
        added = {k: set(v) for k, v in after.items() if before.get(k) != v}
        changes.append(
            {
                "course": ck[0],
                "kind": ck[1],
                "kind_label": KIND_RO.get(ck[1], ck[1]),
                "status": "added" if not before else "removed" if not after else "changed",
                "removed": _entries(removed),
                "added": _entries(added),
            }
        )
    return changes


def reset_changed(db: Session, profile: Profile, changed: set[tuple[str, str]]) -> dict:
    """Remove the profile's swaps/extras and mandatory marks touching the changed courses."""
    removed = set()
    for o in list(profile.overrides):
        touched = {course_kind_of_key(o.source_key), course_kind_of_key(o.target_key)} - {None}
        if touched & changed:
            removed.add((o.action, o.source_key, o.target_key))  # a both-weeks pair counts once
            profile.overrides.remove(o)
            db.delete(o)
    marks = list(profile.mandatory or [])
    kept = [k for k in marks if course_kind_of_key(k) not in changed]
    if len(kept) != len(marks):
        profile.mandatory = kept
    return {"overrides": len(removed), "mandatory": len(marks) - len(kept)}


def apply_revision(db: Session, old: Schedule | None, new: Schedule) -> dict:
    """Compare `new` with the previously active schedule and reset what changed.

    Stores the result in ``new.stats["revision"]`` and returns it."""
    if old is None or old.id == new.id:
        summary: dict = {"previous_id": None, "changes": [], "profiles_reset": 0}
    else:
        changes = compare(get_index(db, old), get_index(db, new))
        summary = {"previous_id": old.id, "previous_name": old.name, "changes": changes, "profiles_reset": 0}
        if changes:
            changed = {(c["course"], c["kind"]) for c in changes}
            for profile in db.execute(select(Profile)).scalars():
                reset = reset_changed(db, profile, changed)
                if reset["overrides"] or reset["mandatory"]:
                    summary["profiles_reset"] += 1
                db.add(
                    Notification(
                        profile_id=profile.id,
                        kind="schedule_update",
                        title=f"Orar nou: {new.name}",
                        data={
                            "schedule_id": new.id,
                            "schedule_name": new.name,
                            "previous_name": old.name,
                            "changes": changes,
                            "reset": reset,
                        },
                    )
                )
            log.info("Schedule %s: %d course(s) changed vs %s", new.name, len(changes), old.name)
        else:
            log.info("Schedule %s: no changes for the tracked groups vs %s", new.name, old.name)
    new.stats = {**(new.stats or {}), "revision": summary}
    db.commit()
    return summary


def import_schedule(
    db: Session,
    parsed: ParsedSchedule,
    name: str,
    filename: str,
    stored_path: str | None,
    extra_stats: dict | None = None,
) -> Schedule:
    """Store a parsed file as the active schedule, then reset what it changed."""
    previous = active_schedule(db)
    schedule = store_schedule(db, parsed, name, filename, stored_path)
    if extra_stats:
        schedule.stats = {**(schedule.stats or {}), **extra_stats}
        db.commit()
    apply_revision(db, previous, schedule)
    db.refresh(schedule)
    return schedule
