from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, UploadFile
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from .. import config
from ..database import get_db
from ..deps import error, require_upload_token
from ..models import Schedule
from ..parser import ScheduleParseError
from ..schemas import ScheduleOut
from ..services import drop_index
from ..source_check import XLSX_MAGIC, check_now, last_check, save_and_import

router = APIRouter(prefix="/api/schedules", tags=["schedules"])


@router.get("", response_model=list[ScheduleOut])
def list_schedules(db: Session = Depends(get_db)):
    return db.execute(select(Schedule).order_by(Schedule.uploaded_at.desc())).scalars().all()


@router.post("", response_model=ScheduleOut, status_code=201, dependencies=[Depends(require_upload_token)])
async def upload_schedule(
    file: UploadFile = File(...),
    name: str | None = Form(default=None),
    db: Session = Depends(get_db),
):
    filename = Path(file.filename or "schedule.xlsx").name
    if not filename.lower().endswith((".xlsx", ".xlsm")):
        raise error(400, "bad_type", "Încarcă un fișier Excel .xlsx.")
    limit = config.MAX_UPLOAD_MB * 1024 * 1024
    data = await file.read(limit + 1)
    if len(data) > limit:
        raise error(413, "too_large", f"Fișierul depășește {config.MAX_UPLOAD_MB} MB.")
    if not data.startswith(XLSX_MAGIC):
        raise error(400, "bad_type", "Fișierul nu pare a fi un .xlsx valid.")

    display = (name or "").strip()[:200] or Path(filename).stem.replace("_", " ")
    try:
        return save_and_import(db, data, display, filename)
    except ScheduleParseError as exc:
        raise error(422, "parse_error", str(exc)) from exc


@router.get("/check")
def get_check_status():
    """Result of the last automatic check of the faculty website."""
    return last_check()


@router.post("/check", dependencies=[Depends(require_upload_token)])
def run_check():
    """Check the faculty website now and import the timetable if it is new."""
    return check_now()


@router.post("/{schedule_id}/activate", response_model=ScheduleOut, dependencies=[Depends(require_upload_token)])
def activate_schedule(schedule_id: int, db: Session = Depends(get_db)):
    schedule = db.get(Schedule, schedule_id)
    if schedule is None:
        raise error(404, "not_found", "Orarul nu a fost găsit.")
    db.execute(update(Schedule).values(is_active=False))
    schedule.is_active = True
    db.commit()
    db.refresh(schedule)
    return schedule


@router.delete("/{schedule_id}", status_code=204, dependencies=[Depends(require_upload_token)])
def delete_schedule(schedule_id: int, db: Session = Depends(get_db)):
    schedule = db.get(Schedule, schedule_id)
    if schedule is None:
        raise error(404, "not_found", "Orarul nu a fost găsit.")
    was_active = schedule.is_active
    stored = schedule.stored_path
    db.delete(schedule)
    db.commit()
    drop_index(schedule_id)
    if stored:
        Path(stored).unlink(missing_ok=True)
    if was_active:  # fall back to the most recent remaining upload
        latest = db.execute(select(Schedule).order_by(Schedule.uploaded_at.desc())).scalars().first()
        if latest:
            latest.is_active = True
            db.commit()
