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


def _neat_layout_workbook() -> bytes:
    """Small workbook in the tidied layout: uppercase days, labelled header row,
    capitalised Impar/Par, and a merged title cell over the label columns."""
    import io

    from openpyxl import Workbook

    wb = Workbook()
    ws = wb.active
    ws.merge_cells("A1:D1")
    ws["E1"], ws["L1"], ws["S1"] = "LUNI", "MARTI", "MIERCURI"
    ws.merge_cells("E1:K1")
    ws.merge_cells("L1:R1")
    ws.merge_cells("S1:Y1")
    ws["AN1"] = "TIP SAPTAMANA"
    for col, label in zip("ABCD", ["Anul", "Specializare", "Grupa", "Semigrupa"]):
        ws[f"{col}2"] = label
    slots = ["8:00-10:00", "10:00-12:00", "12:00-14:00", "14:00-16:00", "16:00-18:00", "18:00-20:00", "20:00-22:00"]
    for day in range(3):
        for i, slot in enumerate(slots):
            ws.cell(row=2, column=5 + day * 7 + i, value=slot)
    ws["A3"], ws["B3"], ws["C3"], ws["D3"], ws["D5"] = 4, "AIA", "4LF432", "A", "B"
    for rng in ("A3:A6", "B3:B6", "C3:C6", "D3:D4", "D5:D6"):
        ws.merge_cells(rng)
    for r, week in zip(range(3, 7), ["Impar", "Par", "Impar", "Par"]):
        ws.cell(row=r, column=40, value=week)  # column AN
    ws["E3"] = "SMP, P, VIII16, Macesanu_G"  # Monday 8:00, whole group, every week
    ws.merge_cells("E3:E6")
    ws["M3"] = "SAR, L, VIII11, Coman_S"  # Tuesday 10:00, subgroup A, every week
    ws.merge_cells("M3:M4")
    ws["N3"] = "SD, L, VI1A, Pitu_C_L"  # Tuesday 12:00, A, odd (impar) only
    ws["N6"] = "SD, L, VI1A, Pitu_C_L"  # Tuesday 12:00, B, even (par) only
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def test_neat_layout():
    p = parse_workbook(_neat_layout_workbook())
    assert p.warnings == []
    assert len(p.slots) == 7
    assert {(s.year, s.specialization, s.group_code) for s in p.sessions} == {("4", "AIA", "4LF432")}
    smp = _find(p, course="SMP")
    assert {(s.subgroup, s.week) for s in smp} == {("A", "odd"), ("A", "even"), ("B", "odd"), ("B", "even")}
    assert {(s.subgroup, s.week) for s in _find(p, course="SAR")} == {("A", "odd"), ("A", "even")}
    assert {(s.subgroup, s.week) for s in _find(p, course="SD")} == {("A", "odd"), ("B", "even")}
    assert all(s.day == 1 for s in _find(p, course="SD"))
