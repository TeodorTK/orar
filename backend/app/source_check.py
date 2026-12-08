"""Automatic import of the official timetable from the faculty website.

Every ``AUTO_CHECK_HOURS`` the page ``SOURCE_PAGE_URL`` is fetched, the link whose
text contains ``SOURCE_LINK_TEXT`` ("Orar licență și masterat (rev. 10)") is
followed, and the Excel file is downloaded. If its content (SHA-256) was never
imported before, it is parsed (only ``TARGET_YEAR`` / ``TARGET_SPECIALIZATION``),
stored and activated; :mod:`revisions` then resets only what changed.
"""

from __future__ import annotations

import asyncio
import hashlib
import logging
import re
import threading
import urllib.request
import uuid
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urljoin, urlparse

from sqlalchemy import select
from sqlalchemy.orm import Session

from . import config
from .database import SessionLocal
from .models import Schedule
from .parser import ScheduleParseError, norm, parse_workbook
from .revisions import import_schedule

log = logging.getLogger("orar.source")

XLSX_MAGIC = b"PK\x03\x04"
USER_AGENT = "OrarIESC/1.0 (+timetable auto-import)"
TIMEOUT = 30

_lock = threading.Lock()
_last: dict = {"at": None, "status": "never", "message": "Verificarea automată nu a rulat încă."}


def last_check() -> dict:
    return {**_last, "enabled": config.AUTO_CHECK_HOURS > 0, "interval_hours": config.AUTO_CHECK_HOURS,
            "page_url": config.SOURCE_PAGE_URL}  # fmt: skip


# ---- link discovery -------------------------------------------------------------------


class _Links(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.links: list[tuple[str, str]] = []
        self._href: str | None = None
        self._text: list[str] = []

    def handle_starttag(self, tag, attrs):
        if tag == "a":
            self._href = dict(attrs).get("href")
            self._text = []

    def handle_data(self, data):
        if self._href is not None:
            self._text.append(data)

    def handle_endtag(self, tag):
        if tag == "a" and self._href is not None:
            self.links.append((self._href, " ".join("".join(self._text).split())))
            self._href = None


def find_link(html: str, page_url: str, link_text: str) -> tuple[str, str] | None:
    """(absolute url, link text) of the Excel link whose text contains `link_text`."""
    parser = _Links()
    parser.feed(html)
    want = norm(link_text)
    excel = [(urljoin(page_url, h), t) for h, t in parser.links if re.search(r"\.xls[xm]?($|\?)", h, re.I)]
    for url, text in excel:
        if want and want in norm(text):
            return url, text
    return None


def _same_site(url: str, page_url: str) -> bool:
    a, b = urlparse(url), urlparse(page_url)
    return a.scheme in ("http", "https") and a.hostname == b.hostname


def _get(url: str, limit: int) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=TIMEOUT) as res:  # noqa: S310 (fixed, configured host)
        data = res.read(limit + 1)
    if len(data) > limit:
        raise ValueError(f"fișierul depășește {limit // (1024 * 1024)} MB")
    return data


# ---- import ---------------------------------------------------------------------------


def _known_hashes(db: Session) -> set[str]:
    return {(s.stats or {}).get("sha256") for s in db.execute(select(Schedule)).scalars()} - {None}


def save_and_import(
    db: Session, data: bytes, name: str, filename: str, source_url: str | None = None
) -> Schedule:
    """Parse (tracked groups only), keep a copy on disk and activate. Raises ScheduleParseError."""
    parsed = parse_workbook(data, config.TARGET_YEAR, config.TARGET_SPECIALIZATION)
    config.ensure_dirs()
    safe = re.sub(r"[^A-Za-z0-9._-]+", "_", filename)[-120:]
    stored = config.UPLOAD_DIR / f"{datetime.now(timezone.utc):%Y%m%d-%H%M%S}-{uuid.uuid4().hex[:8]}-{safe}"
    stored.write_bytes(data)
    extra = {"sha256": hashlib.sha256(data).hexdigest()}
    if source_url:
        extra["source_url"] = source_url
    return import_schedule(db, parsed, name, filename, str(stored), extra)


def _display_name(link_text: str, filename: str) -> str:
    rev = re.search(r"rev\.?\s*_?(\d+)", f"{link_text} {filename}", re.I)
    base = Path(filename).stem.replace("_", " ")
    return f"{base} (automat)" if not rev else f"Orar oficial rev. {rev.group(1)}"


def check_now() -> dict:
    """Fetch the page, download the linked file and import it if it is new."""
    if not _lock.acquire(blocking=False):
        return {**last_check(), "status": "running", "message": "O verificare este deja în curs."}
    try:
        result = _check()
    except Exception as exc:  # network, HTML or parse problems: report, retry next time
        log.warning("Timetable check failed: %s", exc)
        result = {"status": "error", "message": f"Verificarea a eșuat: {exc}"}
    finally:
        _lock.release()
    _last.update(at=datetime.now(timezone.utc).isoformat(), **{k: result.get(k) for k in ("status", "message")})
    _last["schedule_id"] = result.get("schedule_id")
    _last["file_url"] = result.get("file_url")
    return {**last_check(), **result}


def _check() -> dict:
    page_url = config.SOURCE_PAGE_URL
    html = _get(page_url, 2 * 1024 * 1024).decode("utf-8", errors="replace")
    found = find_link(html, page_url, config.SOURCE_LINK_TEXT)
    if found is None:
        return {"status": "error", "message": f"Pe pagina facultății nu s-a găsit link-ul „{config.SOURCE_LINK_TEXT}”."}
    file_url, text = found
    if not _same_site(file_url, page_url):
        return {"status": "error", "message": f"Link-ul găsit duce pe alt site ({file_url}) și a fost ignorat."}

    data = _get(file_url, config.MAX_UPLOAD_MB * 1024 * 1024)
    if not data.startswith(XLSX_MAGIC):
        return {"status": "error", "message": "Fișierul descărcat nu este un .xlsx valid.", "file_url": file_url}
    digest = hashlib.sha256(data).hexdigest()
    filename = Path(unquote(urlparse(file_url).path)).name or "orar.xlsx"

    db = SessionLocal()
    try:
        if digest in _known_hashes(db):
            return {"status": "unchanged", "message": f"Nicio versiune nouă ({text}).", "file_url": file_url}
        try:
            schedule = save_and_import(db, data, _display_name(text, filename), filename, file_url)
        except ScheduleParseError as exc:
            return {"status": "error", "message": f"{filename}: {exc}", "file_url": file_url}
        revision = (schedule.stats or {}).get("revision", {})
        changes = revision.get("changes", [])
        log.info("Imported %s from %s (%d changed course(s))", schedule.name, file_url, len(changes))
        msg = (
            f"{schedule.name} a fost importat: {len(changes)} materii modificate."
            if changes
            else f"{schedule.name} a fost importat."
            if revision.get("previous_id") is None
            else f"{schedule.name} a fost importat, fără modificări pentru grupele urmărite."
        )
        return {"status": "imported", "message": msg, "schedule_id": schedule.id, "file_url": file_url}
    finally:
        db.close()


async def run_forever() -> None:
    """Background loop started with the app (see main.lifespan)."""
    if config.AUTO_CHECK_HOURS <= 0:
        return
    await asyncio.sleep(20)  # let the app finish starting
    while True:
        await asyncio.to_thread(check_now)
        await asyncio.sleep(config.AUTO_CHECK_HOURS * 3600)
