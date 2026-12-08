from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import calendar, config
from ..database import get_db
from ..deps import error, get_active, get_profile
from ..models import Notification, Override, Profile
from ..schemas import MandatoryCreate, OverrideCreate, ProfileCreate, ProfileOut, ProfileUpdate
from ..services import (
    OverrideError,
    active_schedule,
    alternatives,
    create_overrides,
    get_index,
    list_mandatory,
    list_overrides,
    prune_locked_overrides,
    set_mandatory,
    timetable,
    unset_mandatory_key,
    unset_mandatory_override,
)

router = APIRouter(prefix="/api/profiles", tags=["profiles"])


def _out(profile: Profile, **extra) -> dict:
    data = ProfileOut.model_validate(profile).model_dump(mode="json")
    data["override_count"] = len(profile.overrides)
    # changes marked mandatory, counting a both-weeks pair once
    data["mandatory_changes"] = len(
        {(o.action, o.source_key, o.target_key) for o in profile.overrides if o.mandatory}
    )
    return {**data, **extra}


def _raise(exc: OverrideError):
    raise error(exc.status, exc.code, exc.message) from exc


@router.get("")
def list_profiles(db: Session = Depends(get_db)):
    profiles = db.execute(select(Profile).order_by(Profile.name)).scalars().all()
    return [_out(p) for p in profiles]


@router.post("", status_code=201)
def create_profile(body: ProfileCreate, db: Session = Depends(get_db)):
    if db.scalar(select(func.count(Profile.id))) >= config.MAX_PROFILES:
        raise error(400, "limit", "S-a atins numărul maxim de profiluri.")
    profile = Profile(**body.model_dump())
    db.add(profile)
    db.commit()
    db.refresh(profile)
    return _out(profile)


@router.get("/{profile_id}")
def read_profile(profile: Profile = Depends(get_profile)):
    return _out(profile)


@router.patch("/{profile_id}")
def update_profile(body: ProfileUpdate, profile: Profile = Depends(get_profile), db: Session = Depends(get_db)):
    changes = body.model_dump(exclude_unset=True)
    if "name" in changes and changes["name"] is None:
        changes.pop("name")
    if "theme" in changes and changes["theme"] is None:
        changes.pop("theme")
    if "locked" in changes and changes["locked"] is None:
        changes["locked"] = []

    cleared = 0
    class_changed = any(k in changes and changes[k] != getattr(profile, k) for k in ("group_code", "subgroup"))
    if class_changed:
        # Swaps/extras and mandatory marks refer to the old group's classes.
        cleared = len(profile.overrides)
        profile.overrides.clear()
        profile.mandatory = []

    for key, value in changes.items():
        setattr(profile, key, value)

    if "locked" in changes and not class_changed:
        schedule = active_schedule(db)
        idx = get_index(db, schedule) if schedule else None
        cleared += prune_locked_overrides(db, idx, profile)

    db.commit()
    db.refresh(profile)
    return _out(profile, cleared_overrides=cleared)


@router.delete("/{profile_id}", status_code=204)
def delete_profile(profile: Profile = Depends(get_profile), db: Session = Depends(get_db)):
    db.delete(profile)
    db.commit()


@router.get("/{profile_id}/timetable")
def get_timetable(
    on: date | None = Query(default=None, alias="date"),
    week: Literal["odd", "even"] | None = None,
    profile: Profile = Depends(get_profile),
    active=Depends(get_active),
):
    """Timetable for the calendar week containing `date` (default: today in Romania).

    Passing `week` instead forces a parity regardless of dates.
    """
    schedule, idx = active
    info = calendar.week_info(on or calendar.today())
    parity = week or info["parity"]
    return {"schedule_id": schedule.id, "calendar": info, **timetable(idx, profile, parity)}


@router.get("/{profile_id}/alternatives/{session_id}")
def get_alternatives(session_id: int, profile: Profile = Depends(get_profile), active=Depends(get_active)):
    _schedule, idx = active
    try:
        return alternatives(idx, profile, session_id)
    except OverrideError as exc:
        _raise(exc)


@router.get("/{profile_id}/overrides")
def get_overrides(profile: Profile = Depends(get_profile), active=Depends(get_active)):
    _schedule, idx = active
    return list_overrides(idx, profile)


@router.post("/{profile_id}/overrides", status_code=201)
def add_override(
    body: OverrideCreate,
    profile: Profile = Depends(get_profile),
    active=Depends(get_active),
    db: Session = Depends(get_db),
):
    _schedule, idx = active
    try:
        created = create_overrides(
            db, idx, profile, action=body.action, target_id=body.target_id, source_id=body.source_id,
            both_weeks=body.both_weeks, force=body.force,
        )  # fmt: skip
    except OverrideError as exc:
        db.rollback()
        _raise(exc)
    return {"created": [o.id for o in created]}


@router.delete("/{profile_id}/overrides/{override_id}", status_code=204)
def remove_override(override_id: int, profile: Profile = Depends(get_profile), db: Session = Depends(get_db)):
    override = db.get(Override, override_id)
    if override is None or override.profile_id != profile.id:
        raise error(404, "not_found", "Modificarea nu a fost găsită.")
    # A change made "for both weeks" is stored once per week type; removing it from the
    # timetable removes both, otherwise the other half lingers and blocks re-adding it.
    pair = [
        o for o in profile.overrides
        if (o.action, o.source_key, o.target_key) == (override.action, override.source_key, override.target_key)
    ]  # fmt: skip
    if any(o.mandatory for o in pair):
        raise error(
            409, "mandatory",
            "Ora are prezență obligatorie. Elimină mai întâi marcajul, apoi poți anula modificarea.",
        )  # fmt: skip
    for o in pair:
        profile.overrides.remove(o)
        db.delete(o)
    db.commit()


@router.delete("/{profile_id}/overrides")
def clear_overrides(profile: Profile = Depends(get_profile), db: Session = Depends(get_db)):
    """Remove all changes except those marked mandatory."""
    keep = [o for o in profile.overrides if o.mandatory]
    removed = len(profile.overrides) - len(keep)
    profile.overrides[:] = keep
    db.commit()
    return {"removed": removed, "kept": len(keep)}


# ---- mandatory attendance (prezență obligatorie) ----------------------------------


@router.get("/{profile_id}/mandatory")
def get_mandatory(profile: Profile = Depends(get_profile), active=Depends(get_active)):
    _schedule, idx = active
    return list_mandatory(idx, profile)


@router.post("/{profile_id}/mandatory")
def add_mandatory(
    body: MandatoryCreate,
    profile: Profile = Depends(get_profile),
    active=Depends(get_active),
    db: Session = Depends(get_db),
):
    """Mark one of your own activities as mandatory. Conflicting changes are removed."""
    _schedule, idx = active
    try:
        cleared = set_mandatory(db, idx, profile, body.session_id, on=True)
    except OverrideError as exc:
        db.rollback()
        _raise(exc)
    db.commit()
    db.refresh(profile)
    return _out(profile, cleared_overrides=cleared)


@router.delete("/{profile_id}/mandatory")
def remove_mandatory(
    session_id: int | None = None,
    key: str | None = Query(default=None, max_length=300),
    override_id: int | None = None,
    profile: Profile = Depends(get_profile),
    active=Depends(get_active),
    db: Session = Depends(get_db),
):
    """Unmark by `session_id` (any class in the schedule), by `key` (own class, also when it
    is no longer in the timetable) or by `override_id` (a moved/added class)."""
    _schedule, idx = active
    if session_id is not None:
        try:
            set_mandatory(db, idx, profile, session_id, on=False)
        except OverrideError as exc:
            _raise(exc)
    elif override_id is not None:
        if not unset_mandatory_override(idx, profile, override_id):
            raise error(404, "not_found", "Modificarea nu este marcată ca prezență obligatorie.")
    elif key is None or not unset_mandatory_key(profile, key):
        raise error(404, "not_found", "Activitatea nu este marcată ca prezență obligatorie.")
    db.commit()
    db.refresh(profile)
    return _out(profile)


# ---- in-app notifications (new timetable revisions) ----------------------------------


def _notification_out(n: Notification) -> dict:
    return {"id": n.id, "kind": n.kind, "title": n.title, "data": n.data, "read": n.read, "created_at": n.created_at}


@router.get("/{profile_id}/notifications")
def list_notifications(
    unread: bool = Query(default=False),
    profile: Profile = Depends(get_profile),
    db: Session = Depends(get_db),
):
    q = select(Notification).where(Notification.profile_id == profile.id)
    if unread:
        q = q.where(Notification.read.is_(False))
    rows = db.execute(q.order_by(Notification.id.desc()).limit(20)).scalars().all()
    return [_notification_out(n) for n in rows]


@router.post("/{profile_id}/notifications/read", status_code=204)
def mark_notifications_read(profile: Profile = Depends(get_profile), db: Session = Depends(get_db)):
    for n in db.execute(
        select(Notification).where(Notification.profile_id == profile.id, Notification.read.is_(False))
    ).scalars():
        n.read = True
    db.commit()
