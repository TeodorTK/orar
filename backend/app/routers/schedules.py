import re
import uuid
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, UploadFile
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from .. import config
from ..database import get_db
from ..deps import error, require_upload_token
from ..models import Schedule
from ..parser import ScheduleParseError, parse_workbook
from ..schemas import ScheduleOut
from ..services import drop_index, store_schedule

router = APIRouter(prefix="/api/schedules", tags=["schedules"])

XLSX_MAGIC = b"PK\x03\x04"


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

    try:
        parsed = parse_workbook(data)
    except ScheduleParseError as exc:
        raise error(422, "parse_error", str(exc)) from exc

    config.ensure_dirs()
    safe = re.sub(r"[^A-Za-z0-9._-]+", "_", filename)[-120:]
    stored = config.UPLOAD_DIR / f"{datetime.now(timezone.utc):%Y%m%d-%H%M%S}-{uuid.uuid4().hex[:8]}-{safe}"
    stored.write_bytes(data)

    display = (name or "").strip()[:200] or Path(filename).stem.replace("_", " ")
    return store_schedule(db, parsed, display, filename, str(stored))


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
