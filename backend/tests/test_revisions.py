"""Official file format, revision diff + selective reset, notifications, pair removal."""

from pathlib import Path

import pytest

from app.parser import parse_workbook
from app.source_check import find_link

REV10 = Path(__file__).parent / "fixtures" / "ORAR_SEM_1_IESC_rev_10.xlsx"
needs_rev10 = pytest.mark.skipif(not REV10.exists(), reason="official rev 10 file not available")


def _profile(client, **kw):
    body = {"name": "Ana", "group_code": "4LF432", "subgroup": "A", **kw}
    r = client.post("/api/profiles", json=body)
    assert r.status_code == 201, r.text
    return r.json()


def _find(client, pid, q, kind, week="odd"):
    res = client.get(f"/api/classes?profile_id={pid}&week={week}&q={q}&kind={kind}").json()["results"]
    return next(x for x in res if not x["conflicts"] and not x["native"])


@needs_rev10
def test_official_file_only_tracked_groups():
    parsed = parse_workbook(REV10.read_bytes(), "4", "AIA")
    assert len(parsed.sessions) == 162
    assert {s.group_code for s in parsed.sessions} == {"4LF431", "4LF432", "4LF433"}
    assert parsed.slots[0] == ("08:00", "09:50")  # official hours, written "8,00-9,50"
    assert parsed.warnings == []

    def weeks(group, sub, course, kind, day, start):
        return {
            s.week for s in parsed.sessions
            if (s.group_code, s.subgroup, s.course, s.kind, s.day, s.start) == (group, sub, course, kind, day, start)
        }  # fmt: skip

    # No "tip săptămână" column: 1st row of a subgroup = odd, 2nd row = even.
    assert weeks("4LF431", "A", "Optimizari", "L", 2, "12:00") == {"even"}
    assert weeks("4LF432", "A", "SCF", "P", 0, "10:00") == {"even"}
    assert weeks("4LF432", "B", "Optimizari", "L", 2, "14:00") == {"odd"}
    # merged over both rows of the subgroup = every week
    assert weeks("4LF431", "B", "SVA", "L", 4, "12:00") == {"odd", "even"}


def test_find_link():
    html = (
        '<a href="/images/ORAR/2026/ORAR_2026.pdf">Orar PDF</a>'
        '<a href="/images/ORAR/2027/ORAR_SEM_1_IESC_rev_10.xlsx" class="btn"><span>'
        '<i class="fa"></i> Orar licență și masterat (rev. 10)</span></a>'
    )
    page = "https://iesc.unitbv.ro/ro/studenti/consult%C4%83-orarul.html"
    url, text = find_link(html, page, "Orar licenta si masterat")
    assert url == "https://iesc.unitbv.ro/images/ORAR/2027/ORAR_SEM_1_IESC_rev_10.xlsx"
    assert "rev. 10" in text
    assert find_link(html, page, "Orar doctorat") is None


@needs_rev10
def test_new_revision_resets_only_changed_courses(client):
    p = _profile(client)
    pid = p["id"]
    # rev 4 → rev 10: SVA lab moves, SD lab changes room; CAE lab and SD course don't change.
    sva = _find(client, pid, "SVA", "L")
    cae = _find(client, pid, "CAE", "L", week="even")
    assert client.post(f"/api/profiles/{pid}/overrides", json={"action": "extra", "target_id": sva["id"], "force": True}).status_code == 201
    assert client.post(f"/api/profiles/{pid}/overrides", json={"action": "extra", "target_id": cae["id"], "force": True}).status_code == 201
    odd = client.get(f"/api/profiles/{pid}/timetable?week=odd").json()
    own = {(i["session"]["course"], i["session"]["kind"]): i["session"]["id"] for i in odd["items"] if i["status"] == "native"}
    for ck in (("SVA", "L"), ("SD", "C")):
        assert client.post(f"/api/profiles/{pid}/mandatory", json={"session_id": own[ck]}).status_code == 200
    assert client.get(f"/api/profiles/{pid}/notifications").json() == []

    r = client.post("/api/schedules", files={"file": ("ORAR_SEM_1_IESC_rev_10.xlsx", REV10.read_bytes())})
    assert r.status_code == 201, r.text
    revision = r.json()["stats"]["revision"]
    assert [(c["course"], c["kind"]) for c in revision["changes"]] == [("SD", "L"), ("SVA", "L")]

    overrides = client.get(f"/api/profiles/{pid}/overrides").json()
    assert [o["target"]["course"] for o in overrides] == ["CAE"]
    mandatory = client.get(f"/api/profiles/{pid}").json()["mandatory"]
    assert len(mandatory) == 1 and mandatory[0].endswith("|SD|C")

    notes = client.get(f"/api/profiles/{pid}/notifications?unread=true").json()
    assert len(notes) == 1
    assert notes[0]["data"]["reset"] == {"overrides": 1, "mandatory": 1}
    assert [c["course"] for c in notes[0]["data"]["changes"]] == ["SD", "SVA"]
    assert client.post(f"/api/profiles/{pid}/notifications/read").status_code == 204
    assert client.get(f"/api/profiles/{pid}/notifications?unread=true").json() == []

    # Same content again: nothing changes, no new notification.
    r = client.post("/api/schedules", files={"file": ("rev10-copy.xlsx", REV10.read_bytes())})
    assert r.json()["stats"]["revision"]["changes"] == []
    assert len(client.get(f"/api/profiles/{pid}/overrides").json()) == 1
    assert client.get(f"/api/profiles/{pid}/notifications?unread=true").json() == []


def test_removing_a_both_weeks_change_removes_both(client):
    p = _profile(client)
    pid = p["id"]
    res = client.get(f"/api/classes?profile_id={pid}&week=odd&kind=L").json()["results"]
    target = next(x for x in res if x["every_week"] and not x["conflicts"] and not x["native"])
    body = {"action": "extra", "target_id": target["id"], "both_weeks": True}
    created = client.post(f"/api/profiles/{pid}/overrides", json=body).json()["created"]
    assert len(created) == 2

    assert client.delete(f"/api/profiles/{pid}/overrides/{created[0]}").status_code == 204
    assert client.get(f"/api/profiles/{pid}/overrides").json() == []
    # ... so it can be added again right away
    assert client.post(f"/api/profiles/{pid}/overrides", json=body).status_code == 201


def test_readding_fills_in_a_missing_half(client):
    """Data saved before the fix may hold one half of a pair: re-adding adds the other half."""
    from app.database import SessionLocal
    from app.models import Override

    p = _profile(client)
    pid = p["id"]
    res = client.get(f"/api/classes?profile_id={pid}&week=odd&kind=L").json()["results"]
    target = next(x for x in res if x["every_week"] and not x["conflicts"] and not x["native"])
    body = {"action": "extra", "target_id": target["id"], "both_weeks": True}
    created = client.post(f"/api/profiles/{pid}/overrides", json=body).json()["created"]
    with SessionLocal() as db:  # simulate the old bug: only one half removed
        db.delete(db.get(Override, created[0]))
        db.commit()
    r = client.post(f"/api/profiles/{pid}/overrides", json=body)
    assert r.status_code == 201 and len(r.json()["created"]) == 1
    assert len(client.get(f"/api/profiles/{pid}/overrides").json()) == 2
    assert client.post(f"/api/profiles/{pid}/overrides", json=body).status_code == 409
