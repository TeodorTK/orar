"""Prezență obligatorie: per-activity mandatory attendance."""


def _profile(client, **kw):
    r = client.post("/api/profiles", json={"name": "Ana", "group_code": "4LF432", "subgroup": "A", **kw})
    assert r.status_code == 201, r.text
    return r.json()


def _item(client, pid, course, kind, week="odd"):
    tt = client.get(f"/api/profiles/{pid}/timetable?week={week}").json()
    return next(i for i in tt["items"] if i["session"]["course"] == course and i["session"]["kind"] == kind)


def _mark(client, pid, session_id):
    r = client.post(f"/api/profiles/{pid}/mandatory", json={"session_id": session_id})
    assert r.status_code == 200, r.text
    return r.json()


def test_mark_and_unmark(client):
    p = _profile(client)
    sd = _item(client, p["id"], "SD", "L")  # Tue 12:00, odd weeks only for 4LF432 A
    assert sd["mandatory"] is False
    out = _mark(client, p["id"], sd["session"]["id"])
    assert out["mandatory"] == [sd["session"]["key"]]
    assert _item(client, p["id"], "SD", "L")["mandatory"] is True
    # only that activity — other classes are untouched
    assert _item(client, p["id"], "SAR", "L")["mandatory"] is False
    listed = client.get(f"/api/profiles/{p['id']}/mandatory").json()
    assert [m["session"]["course"] for m in listed] == ["SD"]

    r = client.delete(f"/api/profiles/{p['id']}/mandatory?session_id={sd['session']['id']}")
    assert r.status_code == 200 and r.json()["mandatory"] == []
    assert _item(client, p["id"], "SD", "L")["mandatory"] is False


def test_weekly_activity_is_mandatory_in_both_weeks(client):
    p = _profile(client)
    sar = _item(client, p["id"], "SAR", "L")  # Tue 10:00, every week for 4LF432 A
    _mark(client, p["id"], sar["session"]["id"])
    assert _item(client, p["id"], "SAR", "L", "odd")["mandatory"]
    assert _item(client, p["id"], "SAR", "L", "even")["mandatory"]


def test_only_own_classes_can_be_marked(client):
    p = _profile(client)
    other = client.get(f"/api/classes?profile_id={p['id']}&group=4LF431&week=odd").json()["results"][0]
    r = client.post(f"/api/profiles/{p['id']}/mandatory", json={"session_id": other["id"]})
    assert r.status_code == 400 and r.json()["detail"]["code"] == "not_in_schedule"


def test_mandatory_cannot_be_swapped(client):
    p = _profile(client)
    sd = _item(client, p["id"], "SD", "L")
    _mark(client, p["id"], sd["session"]["id"])
    alts = client.get(f"/api/profiles/{p['id']}/alternatives/{sd['session']['id']}").json()
    assert alts["mandatory"] is True
    r = client.post(
        f"/api/profiles/{p['id']}/overrides",
        json={"action": "swap", "source_id": sd["session"]["id"], "target_id": alts["alternatives"][0]["id"], "force": True},
    )
    assert r.status_code == 403 and r.json()["detail"]["code"] == "mandatory"


def test_overlapping_a_mandatory_activity_is_blocked_even_with_force(client):
    p = _profile(client)
    sd = _item(client, p["id"], "SD", "L")  # Tue 12:00 odd
    _mark(client, p["id"], sd["session"]["id"])
    res = client.get(f"/api/classes?profile_id={p['id']}&week=odd&day=1&start=12:00").json()["results"]
    clash = next(x for x in res if x["blocked_by"])
    assert clash["blocked_by"][0]["course"] == "SD"
    for force in (False, True):
        r = client.post(f"/api/profiles/{p['id']}/overrides", json={"action": "extra", "target_id": clash["id"], "force": force})
        assert r.status_code == 409 and r.json()["detail"]["code"] == "mandatory_conflict"
    # Other slots are unaffected: ordinary overlaps can still be forced.
    mon = client.get(f"/api/classes?profile_id={p['id']}&week=odd&day=0&start=08:00").json()["results"]
    normal = next(x for x in mon if x["conflicts"] and not x["blocked_by"])
    r = client.post(f"/api/profiles/{p['id']}/overrides", json={"action": "extra", "target_id": normal["id"], "force": True})
    assert r.status_code == 201


def test_marking_removes_contradicting_changes(client):
    p = _profile(client)
    pid = p["id"]
    sd = _item(client, pid, "SD", "L")
    alts = client.get(f"/api/profiles/{pid}/alternatives/{sd['session']['id']}").json()["alternatives"]
    target = next(a for a in alts if a["week"] == "odd" and not a["conflicts"])
    assert client.post(
        f"/api/profiles/{pid}/overrides", json={"action": "swap", "source_id": sd["session"]["id"], "target_id": target["id"]}
    ).status_code == 201
    # a forced extra on top of the (native) SAR lab, Tue 10:00
    sar = _item(client, pid, "SAR", "L")
    tue10 = client.get(f"/api/classes?profile_id={pid}&week=odd&day=1&start=10:00").json()["results"]
    extra = next(x for x in tue10 if x["conflicts"])
    assert client.post(f"/api/profiles/{pid}/overrides", json={"action": "extra", "target_id": extra["id"], "force": True}).status_code == 201

    out = _mark(client, pid, sd["session"]["id"])  # SD is currently swapped away
    assert out["cleared_overrides"] == 1 and out["override_count"] == 1
    out = _mark(client, pid, sar["session"]["id"])
    assert out["cleared_overrides"] == 1 and out["override_count"] == 0
    statuses = {i["status"] for i in client.get(f"/api/profiles/{pid}/timetable?week=odd").json()["items"]}
    assert statuses == {"native"}


def test_course_lock_and_mandatory_are_independent(client):
    p = _profile(client, locked=["SVA|L"])
    sva = _item(client, p["id"], "SVA", "L")
    assert sva["locked"] is True and sva["mandatory"] is False


def test_group_change_and_stale_keys(client):
    p = _profile(client)
    sd = _item(client, p["id"], "SD", "L")
    _mark(client, p["id"], sd["session"]["id"])
    assert client.patch(f"/api/profiles/{p['id']}", json={"subgroup": "B"}).json()["mandatory"] == []

    # A key that no longer matches the timetable is listed as stale and can be removed by key.
    p2 = _profile(client, name="Ion")
    from app.database import SessionLocal
    from app.models import Profile

    with SessionLocal() as db:
        row = db.get(Profile, p2["id"])
        row.mandatory = ["1|12:00|4LF432|A|Disparut|L"]
        db.commit()
    listed = client.get(f"/api/profiles/{p2['id']}/mandatory").json()
    assert [(m["key"], m["session"]) for m in listed] == [("1|12:00|4LF432|A|Disparut|L", None)]
    r = client.delete(f"/api/profiles/{p2['id']}/mandatory", params={"key": "1|12:00|4LF432|A|Disparut|L"})
    assert r.status_code == 200 and r.json()["mandatory"] == []


def test_migration_adds_column_to_old_database(client):
    """A database created before this feature (no `mandatory` column) upgrades on startup."""
    from sqlalchemy import inspect, text

    from app.database import engine, init_db

    with engine.begin() as conn:
        conn.execute(text("ALTER TABLE profiles DROP COLUMN mandatory"))
        conn.execute(text(
            "INSERT INTO profiles (name, group_code, subgroup, theme, locked, created_at, updated_at) "
            "VALUES ('Vechi', '4LF432', 'A', 'system', '[]', '2026-10-01', '2026-10-01')"
        ))  # fmt: skip
    assert "mandatory" not in {c["name"] for c in inspect(engine).get_columns("profiles")}
    init_db()
    assert "mandatory" in {c["name"] for c in inspect(engine).get_columns("profiles")}
    old = next(p for p in client.get("/api/profiles").json() if p["name"] == "Vechi")
    assert old["mandatory"] == []
    sd = _item(client, old["id"], "SD", "L")
    assert _mark(client, old["id"], sd["session"]["id"])["mandatory"] == [sd["session"]["key"]]


# ---- moved / added classes ------------------------------------------------------


def _swap_sd_lab(client, pid, both_weeks=False):
    """Swap Ana's SD lab (Tue 12:00 odd) to a free one in another group; returns (swap item, target)."""
    sd = _item(client, pid, "SD", "L")
    alts = client.get(f"/api/profiles/{pid}/alternatives/{sd['session']['id']}").json()["alternatives"]
    target = next(a for a in alts if a["week"] == "odd" and not a["conflicts"] and not a["blocked_by"])
    r = client.post(
        f"/api/profiles/{pid}/overrides",
        json={"action": "swap", "source_id": sd["session"]["id"], "target_id": target["id"], "both_weeks": both_weeks},
    )
    assert r.status_code == 201, r.text
    tt = client.get(f"/api/profiles/{pid}/timetable?week=odd").json()
    swap = next(i for i in tt["items"] if i["status"] == "swap")
    return swap, target


def test_moved_class_can_be_marked_and_unmarked(client):
    pid = _profile(client)["id"]
    swap, target = _swap_sd_lab(client, pid)
    assert swap["mandatory"] is False
    _mark(client, pid, swap["session"]["id"])

    tt = client.get(f"/api/profiles/{pid}/timetable?week=odd").json()
    swap = next(i for i in tt["items"] if i["status"] == "swap")
    ghost = next(i for i in tt["items"] if i["status"] == "moved")
    assert swap["mandatory"] is True and ghost["swap_mandatory"] is True
    assert client.get(f"/api/profiles/{pid}/overrides").json()[0]["mandatory"] is True
    listed = client.get(f"/api/profiles/{pid}/mandatory").json()
    assert [(m["action"], m["session"]["course"], m["replaces"]["day"]) for m in listed] == [("swap", "SD", 1)]
    # the profile-level key list is untouched: the flag lives on the change
    prof = client.get(f"/api/profiles/{pid}").json()
    assert prof["mandatory"] == [] and prof["mandatory_changes"] == 1

    r = client.delete(f"/api/profiles/{pid}/mandatory?session_id={swap['session']['id']}")
    assert r.status_code == 200
    tt = client.get(f"/api/profiles/{pid}/timetable?week=odd").json()
    assert next(i for i in tt["items"] if i["status"] == "swap")["mandatory"] is False
    # once unmarked it can be undone normally
    assert client.delete(f"/api/profiles/{pid}/overrides/{swap['override_id']}").status_code == 204


def test_mandatory_change_is_locked_in_place(client):
    pid = _profile(client)["id"]
    swap, _target = _swap_sd_lab(client, pid)
    _mark(client, pid, swap["session"]["id"])
    oid = swap["override_id"]

    # can't be undone
    r = client.delete(f"/api/profiles/{pid}/overrides/{oid}")
    assert r.status_code == 409 and r.json()["detail"]["code"] == "mandatory"
    # "clear all" keeps it
    r = client.delete(f"/api/profiles/{pid}/overrides").json()
    assert r == {"removed": 0, "kept": 1}
    # locking the whole course keeps it
    out = client.patch(f"/api/profiles/{pid}", json={"locked": ["SD|L"]}).json()
    assert out["cleared_overrides"] == 0 and out["override_count"] == 1
    client.patch(f"/api/profiles/{pid}", json={"locked": []})
    # the original (moved-away) class can't be marked mandatory while its swap is locked in
    tt = client.get(f"/api/profiles/{pid}/timetable?week=odd").json()
    ghost = next(i for i in tt["items"] if i["status"] == "moved")
    r = client.post(f"/api/profiles/{pid}/mandatory", json={"session_id": ghost["session"]["id"]})
    assert r.status_code == 409 and r.json()["detail"]["code"] == "mandatory_swap"
    # nothing from another group can be added on top of it, even forced
    s = swap["session"]
    res = client.get(f"/api/classes?profile_id={pid}&week=odd&day={s['day']}&start={s['start']}").json()["results"]
    for other in [x for x in res if x["id"] != s["id"] and not x["added_override_id"]]:
        assert other["blocked_by"], other
        r = client.post(f"/api/profiles/{pid}/overrides", json={"action": "extra", "target_id": other["id"], "force": True})
        assert r.status_code == 409 and r.json()["detail"]["code"] == "mandatory_conflict"


def test_added_extra_can_be_marked(client):
    pid = _profile(client)["id"]
    res = client.get(f"/api/classes?profile_id={pid}&week=even&q=CAE&kind=L").json()["results"]
    target = next(x for x in res if not x["conflicts"])
    assert client.post(f"/api/profiles/{pid}/overrides", json={"action": "extra", "target_id": target["id"]}).status_code == 201
    _mark(client, pid, target["id"])
    tt = client.get(f"/api/profiles/{pid}/timetable?week=even").json()
    extra = next(i for i in tt["items"] if i["status"] == "extra")
    assert extra["mandatory"] is True
    # search marks it as mandatory too
    again = client.get(f"/api/classes?profile_id={pid}&week=even&q=CAE&kind=L").json()["results"]
    assert next(x for x in again if x["id"] == target["id"])["mandatory"] is True


def test_both_weeks_change_is_marked_as_a_pair(client):
    pid = _profile(client)["id"]
    sar = _item(client, pid, "SAR", "L")  # weekly for 4LF432 A
    alts = client.get(f"/api/profiles/{pid}/alternatives/{sar['session']['id']}").json()["alternatives"]
    weekly = next(a for a in alts if a["every_week"] and a["week"] == "odd" and not a["conflicts"])
    r = client.post(
        f"/api/profiles/{pid}/overrides",
        json={"action": "swap", "source_id": sar["session"]["id"], "target_id": weekly["id"], "both_weeks": True},
    )
    assert len(r.json()["created"]) == 2
    _mark(client, pid, weekly["id"])
    for week in ("odd", "even"):
        tt = client.get(f"/api/profiles/{pid}/timetable?week={week}").json()
        assert next(i for i in tt["items"] if i["status"] == "swap")["mandatory"] is True, week
    listed = client.get(f"/api/profiles/{pid}/mandatory").json()
    assert len(listed) == 1  # one entry for the pair
    r = client.delete(f"/api/profiles/{pid}/mandatory?override_id={listed[0]['override_id']}")
    assert r.status_code == 200
    assert all(not o["mandatory"] for o in client.get(f"/api/profiles/{pid}/overrides").json())


def test_two_mandatory_classes_cannot_overlap(client):
    pid = _profile(client)["id"]
    # forced extra on top of Ana's own SAR lab (Tue 10:00), then mark both
    sar = _item(client, pid, "SAR", "L")
    tue10 = client.get(f"/api/classes?profile_id={pid}&week=odd&day=1&start=10:00").json()["results"]
    extra = next(x for x in tue10 if x["conflicts"])
    assert client.post(f"/api/profiles/{pid}/overrides", json={"action": "extra", "target_id": extra["id"], "force": True}).status_code == 201
    _mark(client, pid, extra["id"])
    r = client.post(f"/api/profiles/{pid}/mandatory", json={"session_id": sar["session"]["id"]})
    assert r.status_code == 409 and r.json()["detail"]["code"] == "mandatory_conflict"


def test_migration_adds_override_column(client):
    from sqlalchemy import inspect, text

    from app.database import engine, init_db

    with engine.begin() as conn:
        conn.execute(text("ALTER TABLE overrides DROP COLUMN mandatory"))
    init_db()
    assert "mandatory" in {c["name"] for c in inspect(engine).get_columns("overrides")}
    pid = _profile(client)["id"]
    swap, _ = _swap_sd_lab(client, pid)
    assert swap["mandatory"] is False
