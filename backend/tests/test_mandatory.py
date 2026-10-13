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
    assert r.status_code == 400 and r.json()["detail"]["code"] == "not_native"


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
    assert listed == [{"key": "1|12:00|4LF432|A|Disparut|L", "session": None}]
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
