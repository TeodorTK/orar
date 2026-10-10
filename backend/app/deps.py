import hmac

from fastapi import Depends, Header, HTTPException
from sqlalchemy.orm import Session

from . import config
from .database import get_db
from .models import Profile, Schedule
from .services import ScheduleIndex, active_schedule, get_index


def error(status: int, code: str, message: str) -> HTTPException:
    return HTTPException(status_code=status, detail={"code": code, "message": message})


def require_upload_token(x_upload_token: str | None = Header(default=None)) -> None:
    if config.UPLOAD_TOKEN and not hmac.compare_digest(x_upload_token or "", config.UPLOAD_TOKEN):
        raise error(401, "bad_token", "A valid upload token is required to manage schedule files.")


def get_active(db: Session = Depends(get_db)) -> tuple[Schedule, ScheduleIndex]:
    schedule = active_schedule(db)
    if schedule is None:
        raise error(404, "no_schedule", "No schedule has been uploaded yet.")
    return schedule, get_index(db, schedule)


def get_profile(profile_id: int, db: Session = Depends(get_db)) -> Profile:
    profile = db.get(Profile, profile_id)
    if profile is None:
        raise error(404, "profile_not_found", "Profile not found.")
    return profile
