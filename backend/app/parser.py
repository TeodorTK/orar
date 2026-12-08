"""Parser for IESC-style timetable workbooks.

Expected layout (detected heuristically, so column/row positions may vary):

    row k   :              | luni (merged over its slots) | marti ... | tip saptamana
    row k+1 :          ora | 8:00-10:00 | 10:00-12:00 ... |
    rows... : an | spec | grupa | subgrupa | <cells "Curs, C/L/P/S, Sala, Profesor"> | impar / par

* Each data row is one (group, subgroup, week-parity) combination.
* A merged cell applies to every row/column it covers, e.g. a cell merged over the
  4 rows of a group is a class for the whole group, every week; merged over 2 rows
  of a subgroup means that subgroup has it every week; a lone cell is one parity only.
"""

from __future__ import annotations

import io
import re
import unicodedata
from dataclasses import dataclass, field
from typing import Any

from openpyxl import load_workbook
from openpyxl.worksheet.worksheet import Worksheet

DAY_NAMES = {
    "luni": 0,
    "marti": 1,
    "miercuri": 2,
    "joi": 3,
    "vineri": 4,
    "sambata": 5,
    "duminica": 6,
}

# "8:00-10:00" (manual files) or "8,00-9,50" (official IESC file)
TIME_RE = re.compile(r"^\s*(\d{1,2})[:.,](\d{2})\s*[-–—]\s*(\d{1,2})[:.,](\d{2})\s*$")
GROUP_RE = re.compile(r"^\d*[A-Z]{1,5}\d{2,5}[A-Z]?$")
SUBGROUP_RE = re.compile(r"^[A-Z]$")

KIND_MAP = {
    "C": "C", "CURS": "C",
    "L": "L", "LAB": "L", "LABORATOR": "L",
    "P": "P", "PR": "P", "PROIECT": "P",
    "S": "S", "SEM": "S", "SEMINAR": "S",
}  # fmt: skip

WEEK_MAP = {"impar": "odd", "i": "odd", "odd": "odd", "par": "even", "p": "even", "even": "even"}


class ScheduleParseError(ValueError):
    pass


@dataclass
class ParsedSession:
    day: int
    start: str
    end: str
    week: str
    year: str
    specialization: str
    group_code: str
    subgroup: str
    course: str
    kind: str
    room: str
    professor: str
    raw: str
    slot: int = 0

    @property
    def key(self) -> str:
        return session_key(self.day, self.start, self.group_code, self.subgroup, self.course, self.kind)


@dataclass
class ParsedSchedule:
    sessions: list[ParsedSession] = field(default_factory=list)
    slots: list[tuple[str, str]] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    sheets: list[str] = field(default_factory=list)


def session_key(day: int, start: str, group: str, subgroup: str, course: str, kind: str) -> str:
    return f"{day}|{start}|{group}|{subgroup}|{course}|{kind}"


def norm(value: Any) -> str:
    """Lower-case, strip diacritics (ă â î ș ț …) and collapse whitespace."""
    if value is None:
        return ""
    text = unicodedata.normalize("NFKD", str(value))
    text = "".join(ch for ch in text if not unicodedata.combining(ch))
    return re.sub(r"\s+", " ", text).strip().lower()


def clean(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    return re.sub(r"\s+", " ", str(value)).strip()


def _hhmm(h: str, m: str) -> str:
    return f"{int(h):02d}:{m}"


class _Sheet:
    """Worksheet wrapper that resolves merged cells to their top-left value."""

    def __init__(self, ws: Worksheet):
        self.ws = ws
        self.max_row = ws.max_row
        self.max_col = ws.max_column
        self._anchor: dict[tuple[int, int], tuple[int, int]] = {}
        self._rows: dict[tuple[int, int], tuple[int, int]] = {}
        for rng in ws.merged_cells.ranges:
            for r in range(rng.min_row, rng.max_row + 1):
                for c in range(rng.min_col, rng.max_col + 1):
                    self._anchor[(r, c)] = (rng.min_row, rng.min_col)
                    self._rows[(r, c)] = (rng.min_row, rng.max_row)

    def merged_range(self, row: int, col: int) -> tuple[int, int] | None:
        """(first_row, last_row) of the merged range covering the cell, if any."""
        return self._rows.get((row, col))

    def value(self, row: int, col: int) -> Any:
        r, c = self._anchor.get((row, col), (row, col))
        return self.ws.cell(row=r, column=c).value


def _matches(value: str, wanted: str) -> bool:
    return not wanted or norm(value).replace(" ", "") == norm(wanted).replace(" ", "")


def parse_workbook(data: bytes, year: str = "", specialization: str = "") -> ParsedSchedule:
    """Parse every sheet. If `year` / `specialization` are given, only rows of that
    year and specialization (e.g. "4" / "AIA") are kept; the rest of the faculty is ignored."""
    try:
        wb = load_workbook(io.BytesIO(data), data_only=True)
    except Exception as exc:  # openpyxl raises a variety of zip/xml errors
        raise ScheduleParseError(f"Fișierul Excel nu a putut fi citit: {exc}") from exc

    result = ParsedSchedule()
    errors: list[str] = []
    header_slots: set[tuple[str, str]] = set()
    for ws in wb.worksheets:
        try:
            sessions, warnings, slots = _parse_sheet(_Sheet(ws), year, specialization)
        except ScheduleParseError as exc:
            errors.append(f"Foaia '{ws.title}': {exc}")
            continue
        result.sessions.extend(sessions)
        header_slots.update(slots)
        result.warnings.extend(f"[{ws.title}] {w}" for w in warnings)
        result.sheets.append(ws.title)

    if not result.sessions:
        detail = "; ".join(errors) if errors else "nu s-au găsit ore"
        if (year or specialization) and not errors:
            detail = f"nu s-au găsit ore pentru anul {year or '*'}, specializarea {specialization or '*'}"
        raise ScheduleParseError(f"Nu s-a găsit niciun orar în fișier ({detail}).")
    result.warnings.extend(errors)

    # Global ordered slot list, then de-duplicate occurrences.
    result.slots = sorted(header_slots | {(s.start, s.end) for s in result.sessions})
    slot_index = {start: i for i, (start, _end) in enumerate(result.slots)}
    seen: set[tuple[str, str]] = set()
    unique: list[ParsedSession] = []
    for s in result.sessions:
        ident = (s.key, s.week)
        if ident in seen:
            continue
        seen.add(ident)
        s.slot = slot_index[s.start]
        unique.append(s)
    result.sessions = sorted(unique, key=lambda s: (s.day, s.start, s.group_code, s.subgroup, s.week))
    return result


def _find_time_row(sh: _Sheet) -> tuple[int, list[tuple[int, str, str]]]:
    best_row, best_cols = 0, []
    for r in range(1, min(sh.max_row, 40) + 1):
        cols = []
        for c in range(1, sh.max_col + 1):
            v = sh.ws.cell(row=r, column=c).value
            m = TIME_RE.match(str(v)) if v is not None else None
            if m:
                cols.append((c, _hhmm(m[1], m[2]), _hhmm(m[3], m[4])))
        if len(cols) > len(best_cols):
            best_row, best_cols = r, cols
    if len(best_cols) < 2:
        raise ScheduleParseError("nu s-a găsit rândul cu intervalele orare (ex. '8:00-10:00')")
    return best_row, best_cols


def _find_day_columns(sh: _Sheet, time_row: int, time_cols: list[tuple[int, str, str]]) -> dict[int, int]:
    """Map each time column to a weekday by looking for day names above the time row."""
    for r in range(time_row, 0, -1):
        found = {
            c: DAY_NAMES[norm(sh.value(r, c))]
            for c in range(1, sh.max_col + 1)
            if norm(sh.value(r, c)) in DAY_NAMES
        }
        if not found:
            continue
        mapping: dict[int, int] = {}
        current: int | None = None
        time_col_set = {c for c, _, _ in time_cols}
        for c in range(1, sh.max_col + 1):
            if c in found:
                current = found[c]
            if c in time_col_set and current is not None:
                mapping[c] = current
        if mapping:
            return mapping
    # Fallback: no day header — split columns whenever the time slot restarts.
    mapping, day, prev = {}, 0, None
    for c, start, _ in time_cols:
        if prev is not None and start <= prev:
            day += 1
        mapping[c] = day
        prev = start
    return mapping


def _find_week_col(sh: _Sheet, time_row: int, exclude: set[int]) -> int | None:
    for r in range(1, time_row + 1):
        for c in range(1, sh.max_col + 1):
            if norm(sh.value(r, c)) in ("tip saptamana", "saptamana", "tip sapt", "sapt"):
                return c
    best, best_hits = None, 0
    for c in range(1, sh.max_col + 1):
        if c in exclude:
            continue
        hits = sum(1 for r in range(time_row + 1, sh.max_row + 1) if norm(sh.value(r, c)) in ("par", "impar"))
        if hits > best_hits:
            best, best_hits = c, hits
    return best if best_hits >= 1 else None


def _classify_meta_cols(sh: _Sheet, time_row: int, first_time_col: int, week_col: int | None) -> dict[str, int]:
    """Identify year / specialization / group / subgroup columns left of the timetable."""
    scores: dict[str, tuple[int, int]] = {}  # role -> (hits, col)
    data_rows = range(time_row + 1, sh.max_row + 1)
    for c in range(1, first_time_col):
        if c == week_col:
            continue
        values = [clean(sh.value(r, c)) for r in data_rows]
        values = [v for v in values if v]
        if not values:
            continue
        upper = [v.upper().replace(" ", "") for v in values]
        roles = {
            "group": sum(1 for v in upper if GROUP_RE.match(v)),
            "subgroup": sum(1 for v in upper if SUBGROUP_RE.match(v)),
            "year": sum(1 for v in values if v.isdigit() and 1 <= int(v) <= 6),
            "specialization": sum(1 for v in upper if v.isalpha() and len(v) >= 2),
        }
        for role, hits in roles.items():
            if hits and hits >= len(values) * 0.6 and hits > scores.get(role, (0, 0))[0]:
                scores[role] = (hits, c)
    cols = {role: col for role, (_hits, col) in scores.items()}
    if "group" not in cols:
        raise ScheduleParseError("nu s-a găsit coloana grupelor (valori ca '4LF432')")
    # A column can only play one role; group wins.
    for role in ("subgroup", "year", "specialization"):
        if cols.get(role) == cols["group"]:
            cols.pop(role)
    return cols


def parse_cell(text: str) -> list[tuple[str, str, str, str]]:
    """Parse 'SD, L, VI1B, Pitu_C_L' → [(course, kind, room, professor)].

    A cell can hold several classes on separate lines.
    """
    lines = [ln.strip() for ln in re.split(r"[\r\n]+", text) if ln.strip()]
    if len(lines) > 1 and not all(ln.count(",") >= 2 for ln in lines):
        lines = [" ".join(lines)]  # a single entry that just wrapped
    entries = []
    for line in lines:
        parts = [p.strip() for p in line.split(",")]
        parts += [""] * (4 - len(parts))
        course = re.sub(r"\s+", " ", parts[0])
        kind = KIND_MAP.get(norm(parts[1]).upper().replace(".", ""), "O")
        room = parts[2]
        professor = ", ".join(p for p in parts[3:] if p)
        if course:
            entries.append((course, kind, room, professor))
    return entries


def _implicit_weeks(sh: _Sheet, row: int, meta: dict[str, int]) -> list[str]:
    """Week parity from the row's position inside its subgroup (or group) block:
    1st row → odd (impar), 2nd row → even (par). A one-row block counts for both."""
    for role in ("subgroup", "group"):
        rng = sh.merged_range(row, meta[role])
        if rng is not None and rng[1] > rng[0]:
            return ["odd"] if (row - rng[0]) % 2 == 0 else ["even"]
    return ["odd", "even"]


def _parse_sheet(sh: _Sheet, want_year: str = "", want_spec: str = "") -> tuple[list[ParsedSession], list[str], set[tuple[str, str]]]:
    warnings: list[str] = []
    time_row, time_cols = _find_time_row(sh)
    day_of_col = _find_day_columns(sh, time_row, time_cols)
    time_col_set = {c for c, _, _ in time_cols}
    week_col = _find_week_col(sh, time_row, time_col_set)
    meta = _classify_meta_cols(sh, time_row, min(time_col_set), week_col)
    # The official file has no "tip săptămână" column: each subgroup spans two rows,
    # the first one is the odd week (impar), the second the even week (par).
    implicit_parity = week_col is None and "subgroup" in meta
    if week_col is None and not implicit_parity:
        warnings.append("nu s-a găsit coloana tip săptămână (par/impar) — orele se aplică ambelor săptămâni")
    if "subgroup" not in meta:
        warnings.append("nu s-a găsit coloana subgrupelor — orele se aplică întregii grupe")

    sessions: list[ParsedSession] = []
    for r in range(time_row + 1, sh.max_row + 1):
        group = clean(sh.value(r, meta["group"])).upper().replace(" ", "")
        if not group or not GROUP_RE.match(group):
            continue
        subgroup = clean(sh.value(r, meta["subgroup"])).upper() if "subgroup" in meta else ""
        year = clean(sh.value(r, meta["year"])) if "year" in meta else ""
        spec = clean(sh.value(r, meta["specialization"])) if "specialization" in meta else ""
        if not (_matches(year, want_year) and _matches(spec, want_spec)):
            continue
        if implicit_parity:
            weeks = _implicit_weeks(sh, r, meta)
        elif week_col is not None:
            raw_week = norm(sh.value(r, week_col))
            if raw_week and raw_week not in WEEK_MAP:
                warnings.append(f"rândul {r}: tip de săptămână necunoscut '{raw_week}', se consideră ambele săptămâni")
            weeks = [WEEK_MAP[raw_week]] if raw_week in WEEK_MAP else ["odd", "even"]
        else:
            weeks = ["odd", "even"]

        for c, start, end in time_cols:
            value = sh.value(r, c)
            if value is None or not str(value).strip():
                continue
            text = str(value)
            entries = parse_cell(text)
            if not entries:
                continue
            for course, kind, room, professor in entries:
                if kind == "O":
                    warnings.append(f"tip de activitate necunoscut în '{clean(text)}' (se așteaptă C, L, P sau S)")
                for week in weeks:
                    sessions.append(
                        ParsedSession(
                            day=day_of_col.get(c, 0),
                            start=start,
                            end=end,
                            week=week,
                            year=year,
                            specialization=spec,
                            group_code=group,
                            subgroup=subgroup,
                            course=course,
                            kind=kind,
                            room=room,
                            professor=professor,
                            raw=clean(text),
                        )
                    )
    # Unknown-type warnings repeat once per merged row; keep them unique.
    return sessions, list(dict.fromkeys(warnings)), {(start, end) for _c, start, end in time_cols}
