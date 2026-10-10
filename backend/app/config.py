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

CORS_ORIGINS = [o.strip() for o in os.environ.get("CORS_ORIGINS", "").split(",") if o.strip()]


def ensure_dirs() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
