from server import db


def test_me_and_public_parts(client):
    assert client.get("/api/me").status_code == 401
    assert client.get("/api/entries").status_code == 401
    assert client.get("/api/sheet/nope").status_code == 404


def test_save_entries_by_post(as_user):
    c = as_user("2")  # No. 18 C Flight IC
    ok = c.post("/api/entries", json={"type": "staffing", "key": "2026-12-16|18C", "payload": {"crews": []}})
    assert ok.status_code == 200
    assert c.post("/api/entries", json={"type": "staffing", "key": "2026-12-13|18B", "payload": {}}).status_code == 403
    assert c.post("/api/entries", json={"type": "cycle", "key": "cycle", "payload": {}}).status_code == 403
    assert c.post("/api/entries", json={"type": "bogus", "key": "k", "payload": {}}).status_code == 400
    assert c.post("/api/entries", json={"type": "setting", "key": "presets", "payload": {"list": []}}).status_code == 403
    bad = {"crews": [{"slots": [{"role": "Pilot", "who": "T. Dustan"}]}]}
    r = c.post("/api/entries", json={"type": "staffing", "key": "2026-12-16|18C", "payload": bad})
    assert r.status_code == 422 and "may not be Pilot" in r.json()["detail"]
    assert db.latest("staffing", "2026-12-16|18C") == {"crews": []}


def test_hq_settings(as_user):
    c = as_user("1")  # JAC HQ
    assert c.post("/api/entries", json={"type": "setting", "key": "presets", "payload": {"nolist": 1}}).status_code == 400
    assert c.post("/api/entries", json={"type": "setting", "key": "vehlist", "payload": {"rows": []}}).status_code == 200
    assert c.post("/api/entries", json={"type": "setting", "key": "big", "payload": "x" * 21000}).status_code == 413
    assert {e["key"] for e in c.get("/api/entries").json()} == {"vehlist"}


def test_rules_take_actions_away(as_user):
    db.add_entry("policy", "self:18C", {"deny": ["check"], "hide": [], "tasks": [], "integrations": [], "note": ""}, "1")
    c = as_user("5")  # aircrew of C Flight, tier 'self'
    db.add_entry("setting", "duty|18C", {"casualty": "Crew"}, "2")
    r = c.post("/api/entries", json={"type": "check", "key": "casualty", "payload": {}})
    assert r.status_code == 403 and r.json()["detail"] == "Your rules do not allow this change"


def test_cefo_mine_keeps_only_the_latest(as_user):
    c = as_user("4")
    assert c.put("/api/cefo/mine", json={"mine": 1}).status_code == 400
    c.put("/api/cefo/mine", json={"mine": {"a": 1}})
    c.put("/api/cefo/mine", json={"mine": {"a": 2}})
    assert c.get("/api/cefo/mine").json()["mine"] == {"a": 2}
    assert len(db.history("cefomine")) == 1
    assert all(e["type"] != "cefomine" for e in c.get("/api/entries").json())


def test_receipts(as_user):
    c = as_user("2")
    assert c.post("/api/receipt", content=b"x", headers={"content-type": "image/gif"}).status_code == 415
    png = b"\x89PNG" + b"0" * 200
    path = c.post("/api/receipt", content=png, headers={"content-type": "image/png"}).json()["path"]
    got = c.get(path)
    assert got.status_code == 200 and got.content == png
    assert c.get(path.replace(".png", ".webp")).status_code == 404


def test_static_files(client):
    assert client.get("/").status_code == 200
    r = client.get("/static/js/core.js")
    assert r.status_code == 200 and r.headers["cache-control"] == "no-cache"


def test_forum_signin_without_google(client, monkeypatch):
    """The desktop app signs in with the forum alone: a code in the signature of an ORBAT member's profile."""
    from server.routes import auth as auth_routes
    assert client.post("/auth/forum/signin/start", json={"uid": "999"}).status_code == 400
    code = client.post("/auth/forum/signin/start", json={"uid": "2"}).json()["code"]

    async def missing(uid, c):
        return False, ""
    monkeypatch.setattr(auth_routes, "profile_contains", missing)
    assert client.post("/auth/forum/signin/check").status_code == 404

    async def present(uid, c):
        return (uid == "2" and c == code), "C. Lead"
    monkeypatch.setattr(auth_routes, "profile_contains", present)
    me = client.post("/auth/forum/signin/check").json()
    assert me["forum_uid"] == "2" and me["member"]
    assert client.get("/api/me").json()["forum_display"] == "C. Lead"
    assert client.post("/auth/forum/signin/check").status_code == 400  # the code is used up


def test_report_override_is_hq_only(as_user):
    night = "2026-12-09"
    ic = as_user("2")  # No. 18 C Flight IC
    tick = {"report": {"18C": {"on": True, "by": "C. Lead"}}}
    assert ic.post("/api/entries", json={"type": "check", "key": night, "payload": tick}).status_code == 200
    # the Flight IC cannot set an override: it is dropped, the tick stays
    ic.post("/api/entries", json={"type": "check", "key": night, "payload": {**tick, "reportOvr": {"18C": {"on": True}}}})
    assert "reportOvr" not in db.latest("check", night)
    hq = as_user("1")  # JAC HQ
    ovr = {**tick, "reportOvr": {"18C": {"on": True, "by": "A. Boss", "note": "posted on Discord"}}}
    assert hq.post("/api/entries", json={"type": "check", "key": night, "payload": ovr}).status_code == 200
    assert db.latest("check", night)["reportOvr"]["18C"]["uid"] == "1"
    # the Flight IC saving the night's checks again (without the override) keeps it
    ic = as_user("2")
    ic.post("/api/entries", json={"type": "check", "key": night, "payload": {"18": {"LOAs checked": True}, "report": {"18C": {"on": False}}}})
    got = db.latest("check", night)
    assert got["reportOvr"]["18C"]["note"] == "posted on Discord" and got["18"] == {"LOAs checked": True}
