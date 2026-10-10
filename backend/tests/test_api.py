def _profile(client, **kw):
    body = {"name": "Ana", "group_code": "4LF432", "subgroup": "A", **kw}
    r = client.post("/api/profiles", json=body)
    assert r.status_code == 201, r.text
    return r.json()


def _item(tt, course, kind, day=None):
    return next(
        i for i in tt["items"]
        if i["session"]["course"] == course and i["session"]["kind"] == kind
        and (day is None or i["session"]["day"] == day)
    )  # fmt: skip


def test_meta(client):
    m = client.get("/api/meta").json()
    assert m["schedule"]["stats"]["groups"] == 3
    assert [g["code"] for g in m["groups"]] == ["4LF431", "4LF432", "4LF433"]
    assert m["groups"][0]["subgroups"] == ["A", "B"]
    assert len(m["slots"]) == 7
    sd = next(c for c in m["courses"] if c["course"] == "SD")
    assert sd["kinds"] == ["C", "L"]


def test_upload_rejects_non_excel(client):
    r = client.post("/api/schedules", files={"file": ("x.xlsx", b"hello")})
    assert r.status_code == 400
    assert r.json()["detail"]["code"] == "bad_type"


def test_native_timetable(client):
    p = _profile(client)
    odd = client.get(f"/api/profiles/{p['id']}/timetable?week=odd").json()
    even = client.get(f"/api/profiles/{p['id']}/timetable?week=even").json()
    odd_courses = {(i["session"]["course"], i["session"]["kind"], i["session"]["day"]) for i in odd["items"]}
    even_courses = {(i["session"]["course"], i["session"]["kind"], i["session"]["day"]) for i in even["items"]}
    assert ("SD", "L", 1) in odd_courses and ("SD", "L", 1) not in even_courses
    assert ("Optimizari", "L", 2) in even_courses and ("Optimizari", "L", 2) not in odd_courses
    # Series lecture shared by all three groups is one class with a 3-group audience.
    sd_c = _item(odd, "SD", "C")
    assert [a["group"] for a in sd_c["session"]["audience"]] == ["4LF431", "4LF432", "4LF433"]
    assert sd_c["session"]["every_week"] is True
    assert all(i["status"] == "native" and not i["conflict"] for i in odd["items"])


def test_swap_and_undo(client):
    p = _profile(client)
    odd = client.get(f"/api/profiles/{p['id']}/timetable?week=odd").json()
    sd_lab = _item(odd, "SD", "L")
    alts = client.get(f"/api/profiles/{p['id']}/alternatives/{sd_lab['session']['id']}").json()
    assert alts["alternatives"], "other groups have SD labs"
    assert all(a["course"] == "SD" and a["kind"] == "L" and not a["native"] for a in alts["alternatives"])
    free = next(a for a in alts["alternatives"] if a["week"] == "odd" and not a["conflicts"])

    r = client.post(
        f"/api/profiles/{p['id']}/overrides",
        json={"action": "swap", "source_id": sd_lab["session"]["id"], "target_id": free["id"]},
    )
    assert r.status_code == 201, r.text

    odd = client.get(f"/api/profiles/{p['id']}/timetable?week=odd").json()
    statuses = {i["status"] for i in odd["items"] if i["session"]["course"] == "SD" and i["session"]["kind"] == "L"}
    assert statuses == {"moved", "swap"}

    # Swapping the same class again is rejected
    r = client.post(
        f"/api/profiles/{p['id']}/overrides",
        json={"action": "swap", "source_id": sd_lab["session"]["id"], "target_id": free["id"]},
    )
    assert r.status_code == 409

    oid = r_id = client.get(f"/api/profiles/{p['id']}/overrides").json()[0]["id"]
    assert client.delete(f"/api/profiles/{p['id']}/overrides/{oid}").status_code == 204
    odd = client.get(f"/api/profiles/{p['id']}/timetable?week=odd").json()
    assert _item(odd, "SD", "L")["status"] == "native"
    assert r_id == oid


def test_locked_course_cannot_be_moved(client):
    p = _profile(client, locked=["SD|L"])
    odd = client.get(f"/api/profiles/{p['id']}/timetable?week=odd").json()
    sd_lab = _item(odd, "SD", "L")
    assert sd_lab["locked"] is True
    alts = client.get(f"/api/profiles/{p['id']}/alternatives/{sd_lab['session']['id']}").json()
    assert alts["locked"] is True
    r = client.post(
        f"/api/profiles/{p['id']}/overrides",
        json={"action": "swap", "source_id": sd_lab["session"]["id"], "target_id": alts["alternatives"][0]["id"]},
    )
    assert r.status_code == 403
    assert r.json()["detail"]["code"] == "locked"
    # Pulling an SD lab from another group as an extra is blocked too
    r = client.post(
        f"/api/profiles/{p['id']}/overrides",
        json={"action": "extra", "target_id": alts["alternatives"][0]["id"], "force": True},
    )
    assert r.status_code == 403


def test_locking_prunes_existing_overrides(client):
    p = _profile(client)
    res = client.get(f"/api/classes?profile_id={p['id']}&q=SVA&kind=L&week=odd").json()["results"]
    target = next(x for x in res if not x["conflicts"])
    assert client.post(
        f"/api/profiles/{p['id']}/overrides", json={"action": "extra", "target_id": target["id"]}
    ).status_code == 201
    r = client.patch(f"/api/profiles/{p['id']}", json={"locked": ["SVA|L"]}).json()
    assert r["cleared_overrides"] == 1 and r["override_count"] == 0


def test_extra_conflict_needs_force(client):
    p = _profile(client)
    # Monday 08:00 odd is taken by SMP project; find another group's class in that slot
    res = client.get(f"/api/classes?profile_id={p['id']}&week=odd&day=0&start=08:00").json()["results"]
    clash = next(x for x in res if x["conflicts"])
    r = client.post(f"/api/profiles/{p['id']}/overrides", json={"action": "extra", "target_id": clash["id"]})
    assert r.status_code == 409 and r.json()["detail"]["code"] == "conflict"
    r = client.post(
        f"/api/profiles/{p['id']}/overrides", json={"action": "extra", "target_id": clash["id"], "force": True}
    )
    assert r.status_code == 201
    odd = client.get(f"/api/profiles/{p['id']}/timetable?week=odd").json()
    assert any(i["conflict"] for i in odd["items"] if i["session"]["day"] == 0 and i["session"]["start"] == "08:00")


def test_both_weeks_swap(client):
    p = _profile(client)
    odd = client.get(f"/api/profiles/{p['id']}/timetable?week=odd").json()
    sar_lab = _item(odd, "SAR", "L")  # Tuesday 10:00, every week for 4LF432 A
    assert sar_lab["session"]["every_week"]
    alts = client.get(f"/api/profiles/{p['id']}/alternatives/{sar_lab['session']['id']}").json()["alternatives"]
    weekly = next((a for a in alts if a["every_week"] and a["week"] == "odd" and not a["conflicts"]), None)
    if weekly is None:
        return  # no weekly alternative in this file
    r = client.post(
        f"/api/profiles/{p['id']}/overrides",
        json={"action": "swap", "source_id": sar_lab["session"]["id"], "target_id": weekly["id"], "both_weeks": True},
    )
    assert r.status_code == 201
    assert len(r.json()["created"]) == 2


def test_group_change_clears_overrides(client):
    p = _profile(client)
    res = client.get(f"/api/classes?profile_id={p['id']}&week=even&q=CAE&kind=L").json()["results"]
    target = next(x for x in res if not x["conflicts"])
    client.post(f"/api/profiles/{p['id']}/overrides", json={"action": "extra", "target_id": target["id"]})
    r = client.patch(f"/api/profiles/{p['id']}", json={"subgroup": "B"}).json()
    assert r["cleared_overrides"] == 1 and r["subgroup"] == "B"


def test_reupload_keeps_overrides(client, xlsx_bytes):
    p = _profile(client)
    res = client.get(f"/api/classes?profile_id={p['id']}&week=even&q=CAE&kind=L").json()["results"]
    target = next(x for x in res if not x["conflicts"])
    client.post(f"/api/profiles/{p['id']}/overrides", json={"action": "extra", "target_id": target["id"]})
    assert client.post("/api/schedules", files={"file": ("orar2.xlsx", xlsx_bytes)}).status_code == 201
    even = client.get(f"/api/profiles/{p['id']}/timetable?week=even").json()
    assert any(i["status"] == "extra" for i in even["items"])
    assert even["stale_overrides"] == []


def test_profile_validation(client):
    assert client.post("/api/profiles", json={"name": "   "}).status_code == 422
    assert client.post("/api/profiles", json={"name": "X", "theme": "neon"}).status_code == 422
    p = _profile(client, theme="dark")
    assert p["theme"] == "dark"
    assert client.delete(f"/api/profiles/{p['id']}").status_code == 204
    assert client.get(f"/api/profiles/{p['id']}").status_code == 404


def test_every_week_respects_audience(client):
    # Tue 12:00 SD lab in VI1A: 4LF432 A in odd weeks (N7), 4LF432 B in even weeks (N10).
    res = client.get("/api/classes?day=1&start=12:00&q=SD&kind=L").json()["results"]
    vi1a = [r for r in res if r["room"] == "VI1A"]
    assert {(r["week"], r["audience"][0]["subgroups"][0]) for r in vi1a} == {("odd", "A"), ("even", "B")}
    assert all(r["every_week"] is False for r in vi1a)
