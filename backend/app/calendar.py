"""Calendar helpers: today's date in Romania and odd/even (impar/par) week parity.

Parity is anchored to one known week (``WEEK_ANCHOR_DATE`` / ``WEEK_ANCHOR_PARITY``)
and alternates every Monday from there, in both directions.
"""

from __future__ import annotations

import logging
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from . import config

log = logging.getLogger("orar.calendar")

_PARITY_ALIASES = {"odd": "odd", "impar": "odd", "impara": "odd", "even": "even", "par": "even", "para": "even"}


def _load_tz() -> ZoneInfo:
    try:
        return ZoneInfo(config.TIMEZONE)
    except (ZoneInfoNotFoundError, ValueError):
        log.warning("Unknown TIMEZONE %r, falling back to Europe/Bucharest", config.TIMEZONE)
        return ZoneInfo("Europe/Bucharest")


def _load_anchor() -> tuple[date, str]:
    try:
        anchor = date.fromisoformat(config.WEEK_ANCHOR_DATE)
    except ValueError:
        log.warning("Invalid WEEK_ANCHOR_DATE %r, using 2026-10-05", config.WEEK_ANCHOR_DATE)
        anchor = date(2026, 10, 5)
    parity = _PARITY_ALIASES.get(config.WEEK_ANCHOR_PARITY)
    if parity is None:
        log.warning("Invalid WEEK_ANCHOR_PARITY %r, using 'odd'", config.WEEK_ANCHOR_PARITY)
        parity = "odd"
    return anchor, parity


TZ = _load_tz()
ANCHOR_DATE, ANCHOR_PARITY = _load_anchor()


def today(now: datetime | None = None) -> date:
    """Current date in the configured timezone (Europe/Bucharest by default)."""
    now = now or datetime.now(timezone.utc)
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)
    return now.astimezone(TZ).date()


def monday(d: date) -> date:
    return d - timedelta(days=d.weekday())


def parity(d: date) -> str:
    weeks = (monday(d) - monday(ANCHOR_DATE)).days // 7
    if weeks % 2 == 0:
        return ANCHOR_PARITY
    return "even" if ANCHOR_PARITY == "odd" else "odd"


def week_info(d: date) -> dict:
    start = monday(d)
    return {
        "date": d.isoformat(),
        "week_start": start.isoformat(),
        "week_end": (start + timedelta(days=6)).isoformat(),
        "parity": parity(d),
        "days": [(start + timedelta(days=i)).isoformat() for i in range(7)],
    }


def calendar_meta(now: datetime | None = None) -> dict:
    t = today(now)
    return {
        "timezone": TZ.key,
        "anchor_date": ANCHOR_DATE.isoformat(),
        "anchor_parity": ANCHOR_PARITY,
        "today": t.isoformat(),
        "current": week_info(t),
    }
