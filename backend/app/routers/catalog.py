from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from .. import calendar, config
from ..database import get_db
from ..deps import get_active
from ..models import Profile
from ..schemas import ScheduleOut
from ..services import active_schedule, build_meta, get_index, search

router = APIRouter(prefix="/api", tags=["catalog"])


@router.get("/health")
def health():
    return {"status": "ok"}


@router.get("/meta")
def meta(db: Session = Depends(get_db)):
    schedule = active_schedule(db)
    base = {
        "upload_protected": bool(config.UPLOAD_TOKEN),
        "max_upload_mb": config.MAX_UPLOAD_MB,
        "calendar": calendar.calendar_meta(),
    }
    if schedule is None:
        return {**base, "schedule": None, "slots": [], "days": [0, 1, 2, 3, 4], "groups": [], "courses": []}
    idx = get_index(db, schedule)
    return {**base, "schedule": ScheduleOut.model_validate(schedule).model_dump(mode="json"), **build_meta(idx)}


@router.get("/calendar")
def get_calendar(on: date | None = Query(default=None, alias="date")):
    """Today's date in Romania, the parity anchor, and the week (par/impar) containing `date`."""
    meta = calendar.calendar_meta()
    return {**meta, "week": calendar.week_info(on) if on else meta["current"]}


@router.get("/classes")
def search_classes(
    profile_id: int | None = None,
    week: Literal["odd", "even"] | None = None,
    day: int | None = Query(default=None, ge=0, le=6),
    start: str | None = Query(default=None, max_length=5),
    kind: str | None = Query(default=None, max_length=2),
    group: str | None = Query(default=None, max_length=30),
    q: str | None = Query(default=None, max_length=100),
    include_native: bool = False,
    limit: int = Query(default=300, ge=1, le=1000),
    active=Depends(get_active),
    db: Session = Depends(get_db),
):
    """Search classes across all groups (used for cross-scheduling)."""
    _schedule, idx = active
    profile = db.get(Profile, profile_id) if profile_id else None
    return search(
        idx, profile, week=week, day=day, start=start, kind=kind, group=group, q=q,
        include_native=include_native, limit=limit,
    )  # fmt: skip
