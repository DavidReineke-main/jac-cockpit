from datetime import date, datetime, timedelta, timezone

from server import adverts, db

TODAY = date(2026, 12, 15)  # a Tuesday


def at(d, h=20):
    return datetime(2026, 12, d, h, tzinfo=timezone.utc)


def chan(**kw):
    return {"id": "a", "name": "A", "kind": "discord", "url": "", "start": "2026-12-15", "ad": "", "who": "", "off": False, "limit": None, **kw}


def dates(c, posted=(), plan=None, today=TODAY):
    return [s["date"][5:] for s in adverts.slots(c, list(posted), plan or {}, today)]


def test_every_two_weeks():
    c = chan(limit={"n": 1, "days": 14}, every=14)
    assert dates(c) == ["12-15", "12-29", "01-12"]
    assert dates(c, today=date(2026, 12, 14))[0] == "12-15"
    # late by three days: overdue until posted, then two weeks from the post
    assert dates(c, today=date(2026, 12, 18))[:2] == ["12-15", "01-01"]
    assert dates(c, [at(18)], today=date(2026, 12, 18))[0] == "01-01"
    s = adverts.slots(c, [at(15)], {}, date(2026, 12, 29))[0]
    assert s["date"] == "2026-12-29" and s["free"].startswith("2026-12-29T20:00")


def test_three_in_seven_days_on_weekdays():
    c = chan(limit={"n": 3, "days": 7}, weekdays=[1, 3, 5])
    assert dates(c)[:4] == ["12-15", "12-17", "12-19", "12-22"]
    # a rhythm faster than the limit is held back by it
    fast = chan(limit={"n": 3, "days": 7}, every=1)
    assert dates(fast)[:5] == ["12-15", "12-16", "12-17", "12-22", "12-23"]
    assert dates(fast, [at(15), at(15, 21), at(15, 22)])[0] == "12-22"


def test_plan_moves_but_not_below_the_limit():
    c = chan(limit={"n": 1, "days": 14}, every=14)
    assert dates(c, plan={0: {"date": "2026-12-17"}})[:2] == ["12-17", "12-31"]
    assert dates(c, plan={1: {"date": "2026-12-20"}})[:2] == ["12-15", "12-29"]
    assert dates(chan(every=7), plan={1: {"date": "2026-12-18"}})[:3] == ["12-15", "12-18", "12-25"]
    assert dates(chan(every=7, off=True)) == []
    # the next post shows even when it is further away than the horizon
    assert dates(chan(every=90), [at(15)]) == ["03-15"]


def setup(c):
    assert c.put("/api/adverts/team", json={"rows": [{"uid": "1", "role": "lead"}, {"uid": "6", "role": "view"}, {"uid": "5", "role": "post"}]}).status_code == 200
    start = (datetime.now(timezone.utc)).date().isoformat()
    rows = [chan(start=start, limit={"n": 1, "days": 14}, every=14), chan(id="t", name="T", start=start, every=7)]
    assert c.put("/api/adverts/channels", json={"rows": rows}).status_code == 200


def test_only_the_team_sees_it(as_user):
    c = as_user("2")
    assert c.get("/api/adverts").json() == {"role": None}
    assert c.put("/api/adverts/team", json={"rows": [{"uid": "2", "role": "lead"}]}).status_code == 403
    setup(as_user("1"))
    assert c.get("/api/adverts").json()["role"] == "lead"
    c = as_user("2")
    assert c.get("/api/adverts").json() == {"role": None}
    assert not [e for e in c.get("/api/entries").json() if e["type"].startswith("ad")]
    for etype, key in (("advert", "team"), ("adpost", "x")):
        assert c.post("/api/entries", json={"type": etype, "key": key, "payload": []}).status_code == 400
    c = as_user("6")  # views only
    st = c.get("/api/adverts").json()
    assert st["role"] == "view" and [x["name"] for x in st["team"]] == ["Flt Lt. A. Boss", "2Lt. S. Lt", "SAcr. T. Dustan"]
    assert c.post("/api/adverts/posts", json={"ch": "a", "n": 0}).status_code == 403
    assert c.put("/api/adverts/plan/a/0", json={"date": "2027-01-01"}).status_code == 403
    assert c.put("/api/adverts/texts", json={"rows": []}).status_code == 403


def test_log_and_undo(as_user):
    setup(as_user("1"))
    c = as_user("5")  # posts
    st = c.post("/api/adverts/posts", json={"ch": "a", "n": 0}).json()
    due = (datetime.now(timezone.utc) + timedelta(days=14)).date().isoformat()
    assert st["channels"][0]["slots"][0]["date"] == due and st["channels"][0]["count"] == 1
    assert c.post("/api/adverts/posts", json={"ch": "a", "n": 0}).status_code == 409  # somebody was faster
    r = c.post("/api/adverts/posts", json={"ch": "a", "n": 1})
    assert r.status_code == 409 and "1 in 14 days" in r.json()["detail"]
    assert c.post("/api/adverts/posts", json={"ch": "a", "n": 1, "force": True}).status_code == 200
    assert c.post("/api/adverts/posts", json={"ch": "a", "n": 2, "at": "2099-01-01T00:00:00Z"}).status_code == 400
    assert c.post("/api/adverts/posts", json={"ch": "t", "n": 0, "url": "javascript:alert(1)"}).status_code == 400
    for n in (0, 1):  # a thread has no limit
        assert c.post("/api/adverts/posts", json={"ch": "t", "n": n}).status_code == 200
    first = st["posts"][0]["id"]
    assert len(c.delete(f"/api/adverts/posts/{first}").json()["posts"]) == 3
    assert c.delete(f"/api/adverts/posts/{first}").status_code == 404
    c = as_user("1")
    pid = c.post("/api/adverts/posts", json={"ch": "t", "n": 2}).json()["posts"][-1]["id"]
    assert as_user("5").delete(f"/api/adverts/posts/{pid}").status_code == 403


def test_saving_checks(as_user):
    c = as_user("1")
    setup(c)
    put = lambda part, rows: c.put(f"/api/adverts/{part}", json={"rows": rows}).status_code
    assert put("team", [{"uid": "1", "role": "view"}]) == 400       # no lead left
    assert put("team", [{"uid": "1", "role": "lead"}, {"uid": "999", "role": "post"}]) == 400
    assert put("channels", [chan(every=0)]) == 400
    assert put("channels", [chan(every=7, url="javascript:x")]) == 400
    assert put("channels", [chan(every=7, id="a|b")]) == 400
    assert put("channels", [chan(every=7), chan(every=7)]) == 400
    assert put("nope", []) == 404
    assert c.put("/api/adverts/plan/zz/0", json={}).status_code == 404
    assert c.put("/api/adverts/plan/t/0", json={"date": "2099-01-01", "who": "5"}).json()["channels"][1]["slots"][0]["moved"]
    assert db.latest("advert", "plan|t|0") == {"date": "2099-01-01", "who": "5"}
