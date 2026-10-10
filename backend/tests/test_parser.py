from app.parser import parse_cell, parse_workbook


def _find(parsed, **kw):
    return [s for s in parsed.sessions if all(getattr(s, k) == v for k, v in kw.items())]


def test_structure(xlsx_bytes):
    p = parse_workbook(xlsx_bytes)
    assert p.warnings == []
    assert p.slots[0] == ("08:00", "10:00")
    assert p.slots[-1] == ("20:00", "22:00")  # empty slot still comes from the header
    assert {s.group_code for s in p.sessions} == {"4LF431", "4LF432", "4LF433"}
    assert {s.subgroup for s in p.sessions} == {"A", "B"}
    assert {s.specialization for s in p.sessions} == {"AIA"}
    assert {s.year for s in p.sessions} == {"4"}


def test_merged_over_whole_group_is_weekly_for_both_subgroups(xlsx_bytes):
    p = parse_workbook(xlsx_bytes)
    # E7:E10 → SMP project, 4LF432, Monday 8:00, both subgroups, both weeks
    hits = _find(p, group_code="4LF432", day=0, start="08:00", course="SMP")
    assert {(s.subgroup, s.week) for s in hits} == {("A", "odd"), ("A", "even"), ("B", "odd"), ("B", "even")}
    assert hits[0].kind == "P" and hits[0].room == "VIII16" and hits[0].professor == "Macesanu_G"


def test_merged_over_subgroup_is_weekly(xlsx_bytes):
    p = parse_workbook(xlsx_bytes)
    # M7:M8 → SAR lab, 4LF432 A only, Tuesday 10:00, every week
    hits = _find(p, group_code="4LF432", day=1, start="10:00", course="SAR")
    assert {(s.subgroup, s.week) for s in hits} == {("A", "odd"), ("A", "even")}


def test_single_cell_is_one_parity(xlsx_bytes):
    p = parse_workbook(xlsx_bytes)
    # N7 → SD lab for A in odd (impar) weeks; N10 → SD lab for B in even (par) weeks
    assert [(s.subgroup, s.week) for s in _find(p, group_code="4LF432", day=1, start="12:00")] == [("A", "odd"), ("B", "even")]
    # V8 → Optimizari lab, 4LF432 A, Wednesday 14:00, even (par) only
    assert [(s.subgroup, s.week) for s in _find(p, group_code="4LF432", day=2, start="14:00", subgroup="A")] == [
        ("A", "even")
    ]


def test_diacritics_preserved(xlsx_bytes):
    p = parse_workbook(xlsx_bytes)
    assert any(s.professor == "Ciorîță_A" for s in p.sessions)


def test_parse_cell_variants():
    assert parse_cell("SD, L, VI1B, Pitu_C_L") == [("SD", "L", "VI1B", "Pitu_C_L")]
    assert parse_cell("Fizica, Seminar, A1") == [("Fizica", "S", "A1", "")]
    assert parse_cell("SD, C, A1, X\nSAR, L, B2, Y") == [("SD", "C", "A1", "X"), ("SAR", "L", "B2", "Y")]
    assert parse_cell("Ceva ciudat") == [("Ceva ciudat", "O", "", "")]
