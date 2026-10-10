from datetime import date, datetime, timezone

from app import calendar


def test_anchor_week_is_odd():
    # Default anchor: the week of 5–11 Oct 2026 is odd (impar).
    for d in range(5, 12):
        assert calendar.parity(date(2026, 10, d)) == "odd"


def test_parity_alternates_in_both_directions():
    assert calendar.parity(date(2026, 10, 12)) == "even"  # next Monday
    assert calendar.parity(date(2026, 10, 19)) == "odd"
    assert calendar.parity(date(2026, 10, 4)) == "even"  # Sunday of the previous week
    assert calendar.parity(date(2026, 9, 28)) == "even"
    assert calendar.parity(date(2026, 9, 21)) == "odd"
    assert calendar.parity(date(2027, 1, 4)) == "even"  # 13 weeks later


def test_today_uses_bucharest_time():
    # 22:30 UTC on Sunday 11 Oct is already 01:30 on Monday 12 Oct in Bucharest (UTC+3, summer time).
    late = datetime(2026, 10, 11, 22, 30, tzinfo=timezone.utc)
    assert calendar.today(late) == date(2026, 10, 12)
    assert calendar.calendar_meta(late)["current"]["parity"] == "even"
    # In winter Romania is UTC+2: 21:59 UTC is still the same day.
    assert calendar.today(datetime(2026, 12, 6, 21, 59, tzinfo=timezone.utc)) == date(2026, 12, 6)
    assert calendar.today(datetime(2026, 12, 6, 22, 0, tzinfo=timezone.utc)) == date(2026, 12, 7)


def test_week_info():
    info = calendar.week_info(date(2026, 10, 14))
    assert info["week_start"] == "2026-10-12" and info["week_end"] == "2026-10-18"
    assert info["days"][0] == "2026-10-12" and info["days"][6] == "2026-10-18"
    assert info["parity"] == "even"


def test_calendar_endpoint(client):
    r = client.get("/api/calendar?date=2026-10-08").json()
    assert r["timezone"] == "Europe/Bucharest"
    assert r["anchor_date"] == "2026-10-05" and r["anchor_parity"] == "odd"
    assert r["week"]["parity"] == "odd" and r["week"]["week_start"] == "2026-10-05"
    assert "calendar" in client.get("/api/meta").json()


def test_timetable_by_date(client):
    p = client.post("/api/profiles", json={"name": "Ana", "group_code": "4LF432", "subgroup": "A"}).json()
    odd = client.get(f"/api/profiles/{p['id']}/timetable?date=2026-10-07").json()
    even = client.get(f"/api/profiles/{p['id']}/timetable?date=2026-10-13").json()
    assert odd["week"] == "odd" and odd["calendar"]["week_start"] == "2026-10-05"
    assert even["week"] == "even" and even["calendar"]["week_start"] == "2026-10-12"
    # SD lab on Tuesday is odd-week only for 4LF432 A
    has_sd_lab = lambda t: any(i["session"]["course"] == "SD" and i["session"]["kind"] == "L" for i in t["items"])  # noqa: E731
    assert has_sd_lab(odd) and not has_sd_lab(even)
