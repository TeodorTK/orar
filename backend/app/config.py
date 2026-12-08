"""Runtime configuration, read from environment variables."""

import os
from pathlib import Path


def _env_int(name: str, default: int) -> int:
    try:
        return int(os.environ.get(name, default))
    except ValueError:
        return default


DATA_DIR = Path(os.environ.get("DATA_DIR", Path(__file__).resolve().parent.parent / "data"))
UPLOAD_DIR = DATA_DIR / "uploads"
DATABASE_URL = os.environ.get("DATABASE_URL", f"sqlite:///{DATA_DIR / 'orar.db'}")

# Built frontend (Vite `dist/`). Served by FastAPI when present.
STATIC_DIR = Path(os.environ.get("STATIC_DIR", Path(__file__).resolve().parent.parent / "static"))

# If set, uploading / activating / deleting schedule files requires this token
# (sent as the `X-Upload-Token` header). Leave empty to allow anyone to upload.
UPLOAD_TOKEN = os.environ.get("UPLOAD_TOKEN", "").strip()

MAX_UPLOAD_MB = _env_int("MAX_UPLOAD_MB", 5)
MAX_PROFILES = _env_int("MAX_PROFILES", 500)

# ---- Week parity (săptămână pară / impară) --------------------------------------
# All "today" calculations use this timezone.
TIMEZONE = os.environ.get("TIMEZONE", "Europe/Bucharest").strip() or "Europe/Bucharest"
# Any date inside a week whose parity you know, plus that parity ("odd"/"impar" or "even"/"par").
# Every other week's parity is derived by counting whole weeks (Mon–Sun) from this anchor.
WEEK_ANCHOR_DATE = os.environ.get("WEEK_ANCHOR_DATE", "2026-10-05").strip()
WEEK_ANCHOR_PARITY = os.environ.get("WEEK_ANCHOR_PARITY", "odd").strip().lower()

# ---- Which part of the faculty timetable to keep --------------------------------
# The official file holds every year and specialization; only these rows are imported.
# Leave empty to import everything.
TARGET_YEAR = os.environ.get("TARGET_YEAR", "4").strip()
TARGET_SPECIALIZATION = os.environ.get("TARGET_SPECIALIZATION", "AIA").strip()

# ---- Automatic check of the faculty website ----------------------------------------
# Page that links the official Excel file, and the text of the link to follow.
SOURCE_PAGE_URL = os.environ.get(
    "SOURCE_PAGE_URL", "https://iesc.unitbv.ro/ro/studenti/consult%C4%83-orarul.html"
).strip()
SOURCE_LINK_TEXT = os.environ.get("SOURCE_LINK_TEXT", "Orar licență și masterat").strip()
# Hours between checks; 0 disables the automatic check.
AUTO_CHECK_HOURS = float(os.environ.get("AUTO_CHECK_HOURS", "6") or 0)

CORS_ORIGINS = [o.strip() for o in os.environ.get("CORS_ORIGINS", "").split(",") if o.strip()]


def ensure_dirs() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
