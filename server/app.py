"""CEFO Hub: one place for the CEFO, from the Sergeant Major's arsenal to the player's import and the CSM crate.

- The Google Sheet stays the CEFO everyone knows. The server reads it by link (every CEFO and STORES tab).
- Behind each slot (a role column, a vehicle column) the server keeps the real loadout: the ACE arsenal export
  the Sergeant Major pasted, or the vehicle's contents. Every update is a version with who, when and what changed.
- Players copy a slot's loadout for ACE Arsenal › Import, or build their own from it and keep it.
- Public, read-only feeds for the CSM crate in game and for RLC presets.

Run:  uvicorn server.app:app --host 127.0.0.1 --port 8090
"""
from __future__ import annotations

import asyncio
import json
import os
import re
import sqlite3
import time
from datetime import datetime, timezone
from pathlib import Path

import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token
from starlette.middleware.sessions import SessionMiddleware

from . import loadout as L
from . import sheet as S

ROOT = Path(__file__).resolve().parent.parent
GOOGLE_CLIENT_ID = os.environ.get("GOOGLE_CLIENT_ID", "")
SESSION_SECRET = os.environ.get("SESSION_SECRET", "")
COOKIE_SECURE = os.environ.get("COOKIE_SECURE", "1") == "1"
DB_PATH = os.environ.get("DB_PATH", str(ROOT / "data" / "cefo.db"))
SHEET_ID = os.environ.get("SHEET_ID", "15WxRwSIqq4skR7GCujstUOANfCgSjW3LxO6hTxS-Bg8")
ADMIN_EMAILS = {e.strip().lower() for e in os.environ.get("ADMIN_EMAILS", "").split(",") if e.strip()}
# display names of Arma classes, from the JAC cockpit's arsenal catalogue (optional)
NAMES_URL = os.environ.get("NAMES_URL", "https://jac-cockpit.davidreineke.de/api/arsenal/names")
if not SESSION_SECRET:
    raise SystemExit("Set SESSION_SECRET (a long random string) in the environment")

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(SessionMiddleware, secret_key=SESSION_SECRET, session_cookie="cefo_session",
                   max_age=30 * 24 * 3600, same_site="lax", https_only=COOKIE_SECURE)


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


# ---------- storage ----------
def db() -> sqlite3.Connection:
    Path(DB_PATH).parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(DB_PATH)
    con.row_factory = sqlite3.Row
    con.executescript("""
    create table if not exists versions(id integer primary key, slot_key text, kind text, ts text, email text, name text,
        input text, items text, lines text, diff_items text, diff_sheet text, note text, tab text, unit text, role text);
    create index if not exists versions_slot on versions(slot_key, id);
    create table if not exists editors(email text primary key, tabs text, added_by text, ts text);
    create table if not exists labels(cls text primary key, class text, label text, email text, ts text);
    create table if not exists names(cls text primary key, class text, name text, slot text, ts text);
    create table if not exists mine(id integer primary key, sub text, email text, name text, slot_key text, input text, ts text);
    create table if not exists settings(key text primary key, value text);
    """)
    return con


def setting(key: str, default: str = "") -> str:
    with db() as con:
        r = con.execute("select value from settings where key=?", (key,)).fetchone()
    return r["value"] if r else default


def sheet_id() -> str:
    return setting("sheet_id", SHEET_ID)


# ---------- who ----------
def who(request: Request) -> dict:
    s = request.session
    email = (s.get("email") or "").lower()
    out = {"signed_in": bool(s.get("sub")), "email": email, "name": s.get("gname") or "", "admin": email in ADMIN_EMAILS, "tabs": []}
    if email:
        with db() as con:
            r = con.execute("select tabs from editors where email=?", (email,)).fetchone()
        if out["admin"]:
            out["tabs"] = ["*"]
        elif r:
            out["tabs"] = json.loads(r["tabs"] or '["*"]')
    out["editor"] = bool(out["tabs"])
    return out


def can_edit(me: dict, gid: str) -> bool:
    return "*" in me["tabs"] or gid in me["tabs"]


def need_signed_in(request: Request) -> dict:
    me = who(request)
    if not me["signed_in"]:
        raise HTTPException(401, "Sign in with Google first")
    return me


def need_admin(request: Request) -> dict:
    me = who(request)
    if not me["admin"]:
        raise HTTPException(403, "Only an admin can do that")
    return me


# ---------- the sheet, parsed ----------
_state: dict = {"t": 0, "data": None}
_lock = asyncio.Lock()


async def state(force: bool = False) -> dict:
    async with _lock:
        if not force and _state["data"] and time.time() - _state["t"] < S.CACHE_SECONDS:
            return _state["data"]
        if force:
            S.clear_cache()
        sid = sheet_id()
        tabs = await S.tab_list(sid)
        use = [t for t in tabs if t["kind"] or t["master"]]
        rows = await asyncio.gather(*(S.tab_rows(sid, t["gid"], force) for t in use), return_exceptions=True)
        parsed, master = [], {}
        for t, r in zip(use, rows):
            if isinstance(r, Exception):
                continue
            if t["master"]:
                master.update(S.parse_master(r))
            elif t["kind"]:
                parsed.append(S.parse_tab(r, t["gid"], t["name"], t["kind"]))
        data = {"sheet_id": sid, "tabs": parsed, "master": master, "read": now(),
                "slots": {s["key"]: s for t in parsed for s in t["slots"]}}
        _state.update(t=time.time(), data=data)
        return data


async def slot_or_404(key: str) -> dict:
    st = await state()
    s = st["slots"].get(key)
    if not s:
        raise HTTPException(404, "No such slot in the sheet (was the role renamed?)")
    return s


# ---------- labels: what a class is called in the CEFO ----------
async def fetch_names(classes: list[str]) -> None:
    """Asks the cockpit's arsenal catalogue for display names of classes we have not seen yet; remembers misses too."""
    if not NAMES_URL or not classes:
        return
    with db() as con:
        known = {r["cls"] for r in con.execute(f"select cls from names where cls in ({','.join('?' * len(classes))})", [c.lower() for c in classes])}
    todo = [c for c in dict.fromkeys(classes) if c.lower() not in known]
    got: dict = {}
    try:
        async with httpx.AsyncClient(timeout=10) as c:
            for i in range(0, len(todo), 100):
                r = await c.get(NAMES_URL, params={"c": ",".join(todo[i:i + 100])})
                if r.status_code == 200:
                    got.update(r.json())
    except Exception:
        return
    with db() as con:
        for c in todo:
            e = got.get(c) or {}
            con.execute("insert or replace into names values(?,?,?,?,?)", (c.lower(), c, e.get("n", ""), e.get("s", ""), now()))


def labeler(st: dict):
    with db() as con:
        over = {r["cls"]: r["label"] for r in con.execute("select cls, label from labels")}
        names = {r["cls"]: r["name"] for r in con.execute("select cls, name from names where name != ''")}
    master = st["master"]

    def label_of(c: str) -> str:
        k = c.lower()
        return over.get(k) or (master.get(k) or {}).get("label") or names.get(k) or c

    def source(c: str) -> str:
        k = c.lower()
        return "label" if k in over else "master" if k in master else "name" if k in names else "class"

    return label_of, source


def with_labels(items: list[dict], label_of, source) -> list[dict]:
    return [{**i, "label": label_of(i["c"]), "src": source(i["c"])} for i in items]


# ---------- versions ----------
def latest(con, key: str):
    return con.execute("select * from versions where slot_key=? order by id desc limit 1", (key,)).fetchone()


def latest_all(con) -> dict:
    return {r["slot_key"]: r for r in con.execute("select v.* from versions v join (select slot_key, max(id) m from versions group by slot_key) x on v.id=x.m")}


def vrow(r, full: bool = False) -> dict:
    d = {k: r[k] for k in ("id", "slot_key", "kind", "ts", "email", "name", "note", "tab", "unit", "role")}
    d["diff_items"] = json.loads(r["diff_items"] or "[]")
    d["diff_sheet"] = json.loads(r["diff_sheet"] or "[]")
    if full:
        d["input"] = r["input"]
        d["items"] = json.loads(r["items"] or "[]")
        d["lines"] = json.loads(r["lines"] or "[]")
    return d


def items_for(slot: dict, text: str) -> list[dict]:
    return L.items_of(L.parse_export(text)[0]) if slot["kind"] == "cefo" else L.parse_stores(text)


def sheet_diff(slot: dict, lines: list[dict]) -> list[dict]:
    return L.diff_lines([x for x in slot["lines"] if x["label"]], lines)


async def compute(slot: dict, text: str) -> dict:
    try:
        items = items_for(slot, text)
    except L.BadInput as e:
        raise HTTPException(400, str(e))
    st = await state()
    await fetch_names([i["c"] for i in items])
    label_of, source = labeler(st)
    lines = L.lines_from(items, label_of, slot["lines"])
    with db() as con:
        prev = latest(con, slot["key"])
    prev_items = json.loads(prev["items"]) if prev else []
    return {"items": with_labels(items, label_of, source),
            "lines": lines,
            "text": "\n".join(L.line_text(x) for x in lines),
            "diff_items": [{**d, "label": label_of(d["c"])} for d in L.diff_items(prev_items, items)],
            "diff_sheet": sheet_diff(slot, lines),
            "unlabelled": sorted({i["c"] for i in items if source(i["c"]) in ("class", "name")}),
            "first": prev is None}


# ---------- pages ----------
@app.get("/")
async def index():
    return FileResponse(ROOT / "web" / "index.html", headers={"Cache-Control": "no-cache"})


app.mount("/static", StaticFiles(directory=ROOT / "web"), name="static")


# ---------- auth ----------
@app.get("/api/config")
async def config(request: Request):
    return {"google_client_id": GOOGLE_CLIENT_ID, "me": who(request), "sheet_id": sheet_id()}


@app.post("/auth/google")
async def auth_google(request: Request):
    body = await request.json()
    try:
        info = id_token.verify_oauth2_token(body.get("credential", ""), google_requests.Request(), GOOGLE_CLIENT_ID)
    except ValueError:
        raise HTTPException(401, "Google sign-in could not be verified")
    if not info.get("email_verified", True):
        raise HTTPException(401, "That Google account has no verified email")
    request.session.update({"sub": info["sub"], "email": info.get("email", ""), "gname": info.get("name", "")})
    return who(request)


if os.environ.get("DEV_LOGIN") == "1":
    @app.get("/auth/dev")
    async def dev_login(request: Request, email: str = "dev@localhost"):
        """Local testing only. Never set DEV_LOGIN on the server."""
        request.session.update({"sub": "dev-" + email, "email": email, "gname": email.split("@")[0]})
        return who(request)


@app.post("/auth/logout")
async def logout(request: Request):
    request.session.clear()
    return {"ok": True}


# ---------- the CEFO ----------
def status_of(slot: dict, v, label_of) -> dict:
    if not v:
        return {"set": False}
    lines = L.lines_from(json.loads(v["items"]), label_of, slot["lines"])
    return {"set": True, "ts": v["ts"], "by": v["name"] or v["email"], "vid": v["id"], "sheet_diff": len(sheet_diff(slot, lines))}


@app.get("/api/tabs")
async def tabs(request: Request, force: int = 0):
    me = who(request)
    try:
        st = await state(bool(force) and me["editor"])
    except Exception as e:
        raise HTTPException(502, f"Could not read the CEFO sheet: {e}")
    with db() as con:
        cur = latest_all(con)
    label_of, _ = labeler(st)
    out = []
    for t in st["tabs"]:
        out.append({"gid": t["gid"], "name": t["name"], "kind": t["kind"], "info": t["info"], "can_edit": can_edit(me, t["gid"]),
                    "slots": [{k: s[k] for k in ("key", "unit", "role", "col", "kind")} | {"status": status_of(s, cur.get(s["key"]), label_of),
                               "count": sum(1 for x in s["lines"] if x["label"])} for s in t["slots"]]})
    return {"sheet_id": st["sheet_id"], "read": st["read"], "tabs": out}


@app.get("/api/slot/{key}")
async def slot(key: str, request: Request):
    me = who(request)
    s = await slot_or_404(key)
    st = await state()
    with db() as con:
        cur = latest(con, key)
        hist = [vrow(r) for r in con.execute("select * from versions where slot_key=? order by id desc limit 50", (key,))]
    label_of, source = labeler(st)
    out = {"slot": s, "can_edit": can_edit(me, s["gid"]), "history": hist, "current": None}
    if cur:
        items = json.loads(cur["items"])
        lines = L.lines_from(items, label_of, s["lines"])
        out["current"] = {**vrow(cur, True), "items": with_labels(items, label_of, source), "lines": lines,
                          "text": "\n".join(L.line_text(x) for x in lines), "sheet_diff": sheet_diff(s, lines)}
        if s["kind"] == "stores":
            out["current"]["sqf"] = L.stores_sqf(s["role"], items)
            out["current"]["rlc"] = L.rlc_presets([(L.rlc_name(s["tab"].replace("STORES", "").replace("Stores", "").strip(), s["role"]), items)])
    return out


@app.get("/api/version/{vid}")
async def version(vid: int):
    with db() as con:
        r = con.execute("select * from versions where id=?", (vid,)).fetchone()
    if not r:
        raise HTTPException(404, "No such version")
    return vrow(r, True)


@app.post("/api/slot/{key}/preview")
async def preview(key: str, request: Request):
    me = who(request)
    s = await slot_or_404(key)
    if not can_edit(me, s["gid"]):
        raise HTTPException(403, "You may not change this tab")
    return await compute(s, (await request.json()).get("text", ""))


@app.post("/api/slot/{key}/save")
async def save(key: str, request: Request):
    me = who(request)
    s = await slot_or_404(key)
    if not can_edit(me, s["gid"]):
        raise HTTPException(403, "You may not change this tab")
    body = await request.json()
    text = (body.get("text") or "").strip()
    r = await compute(s, text)
    if not r["diff_items"] and not r["first"]:
        raise HTTPException(409, "Nothing changed against the current loadout")
    items = [{k: i[k] for k in ("c", "n", "kind")} for i in r["items"]]
    with db() as con:
        cur = con.execute("insert into versions(slot_key, kind, ts, email, name, input, items, lines, diff_items, diff_sheet, note, tab, unit, role) "
                          "values(?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                          (key, s["kind"], now(), me["email"], me["name"], text, json.dumps(items), json.dumps(r["lines"]),
                           json.dumps(r["diff_items"]), json.dumps(r["diff_sheet"]), (body.get("note") or "")[:500], s["tab"], s["unit"], s["role"]))
    return {"id": cur.lastrowid, **r}


@app.get("/api/changes")
async def changes(limit: int = 100, gid: str = ""):
    q, a = "select * from versions", []
    if gid:
        q, a = q + " where slot_key like ?", [gid + ":%"]
    with db() as con:
        rows = [vrow(r) for r in con.execute(q + " order by id desc limit ?", a + [min(max(limit, 1), 500)])]
    return rows


@app.post("/api/refresh")
async def refresh(request: Request):
    if not who(request)["editor"]:
        raise HTTPException(403, "Only editors can re-read the sheet")
    st = await state(True)
    return {"read": st["read"], "tabs": len(st["tabs"])}


# ---------- labels ----------
@app.get("/api/labels")
async def labels():
    st = await state()
    with db() as con:
        over = [dict(r) for r in con.execute("select class, label, email, ts from labels order by label")]
        used = {}
        for v in latest_all(con).values():
            for i in json.loads(v["items"]):
                used.setdefault(i["c"].lower(), i["c"])
    label_of, source = labeler(st)
    return {"labels": over, "used": sorted(({"c": c, "label": label_of(c), "src": source(c)} for c in used.values()), key=lambda x: (x["src"] != "class", x["src"] != "name", x["label"].lower()))}


@app.post("/api/labels")
async def set_label(request: Request):
    me = who(request)
    if not me["editor"]:
        raise HTTPException(403, "Only editors can name items")
    b = await request.json()
    c, lab = (b.get("c") or "").strip(), " ".join((b.get("label") or "").split())
    if not c:
        raise HTTPException(400, "Which class?")
    with db() as con:
        if lab:
            con.execute("insert or replace into labels values(?,?,?,?,?)", (c.lower(), c, lab, me["email"], now()))
        else:
            con.execute("delete from labels where cls=?", (c.lower(),))
    return {"ok": True}


@app.post("/api/names")
async def names_of(request: Request):
    """CEFO labels of classes, for the loadout builder."""
    classes = [str(c) for c in (await request.json()).get("c", [])][:400]
    await fetch_names(classes)
    label_of, _ = labeler(await state())
    return {c: label_of(c) for c in classes}


# ---------- my loadouts ----------
@app.get("/api/mine")
async def mine(request: Request):
    me = need_signed_in(request)
    with db() as con:
        return [dict(r) for r in con.execute("select id, name, slot_key, input, ts from mine where sub=? order by ts desc", (request.session["sub"],))]


@app.post("/api/mine")
async def save_mine(request: Request):
    need_signed_in(request)
    b = await request.json()
    text, name = (b.get("input") or "").strip(), " ".join((b.get("name") or "").split())[:80]
    if not name:
        raise HTTPException(400, "Give it a name")
    try:
        L.parse_export(text)
    except L.BadInput as e:
        raise HTTPException(400, str(e))
    sub = request.session["sub"]
    with db() as con:
        if b.get("id"):
            n = con.execute("update mine set name=?, slot_key=?, input=?, ts=? where id=? and sub=?", (name, b.get("slot_key") or "", text, now(), int(b["id"]), sub)).rowcount
            if not n:
                raise HTTPException(404, "Not yours")
            return {"id": int(b["id"])}
        if con.execute("select count(*) from mine where sub=?", (sub,)).fetchone()[0] >= 100:
            raise HTTPException(400, "100 saved loadouts is the limit")
        cur = con.execute("insert into mine(sub, email, name, slot_key, input, ts) values(?,?,?,?,?,?)",
                          (sub, request.session.get("email", ""), name, b.get("slot_key") or "", text, now()))
        return {"id": cur.lastrowid}


@app.delete("/api/mine/{mid}")
async def delete_mine(mid: int, request: Request):
    need_signed_in(request)
    with db() as con:
        con.execute("delete from mine where id=? and sub=?", (mid, request.session["sub"]))
    return {"ok": True}


@app.post("/api/compare")
async def compare(request: Request):
    """A player's own loadout against the slot it came from: what is more than the CEFO gives."""
    b = await request.json()
    s = await slot_or_404(b.get("slot_key", ""))
    try:
        mine_items = L.items_of(L.parse_export(b.get("input", ""))[0])
    except L.BadInput as e:
        raise HTTPException(400, str(e))
    with db() as con:
        cur = latest(con, s["key"])
    base = json.loads(cur["items"]) if cur else []
    label_of, _ = labeler(await state())
    return [{**d, "label": label_of(d["c"])} for d in L.diff_items(base, mine_items)]


# ---------- admin ----------
@app.get("/api/admin")
async def admin(request: Request):
    need_admin(request)
    with db() as con:
        eds = [dict(r) for r in con.execute("select * from editors order by email")]
    return {"editors": eds, "admins": sorted(ADMIN_EMAILS), "sheet_id": sheet_id(), "default_sheet_id": SHEET_ID}


@app.post("/api/admin/editors")
async def add_editor(request: Request):
    me = need_admin(request)
    b = await request.json()
    email = (b.get("email") or "").strip().lower()
    if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email):
        raise HTTPException(400, "That is not an email address")
    tabs = [str(t) for t in (b.get("tabs") or ["*"])]
    with db() as con:
        con.execute("insert or replace into editors values(?,?,?,?)", (email, json.dumps(tabs), me["email"], now()))
    return {"ok": True}


@app.delete("/api/admin/editors/{email}")
async def del_editor(email: str, request: Request):
    need_admin(request)
    with db() as con:
        con.execute("delete from editors where email=?", (email.lower(),))
    return {"ok": True}


@app.post("/api/admin/sheet")
async def set_sheet(request: Request):
    need_admin(request)
    sid = (await request.json()).get("sheet_id", "").strip()
    m = re.search(r"/d/([A-Za-z0-9_-]{20,})", sid)
    sid = m.group(1) if m else sid
    if sid and not re.fullmatch(r"[A-Za-z0-9_-]{20,}", sid):
        raise HTTPException(400, "Paste the sheet's link or its id")
    try:
        await S.tab_list(sid or SHEET_ID)
    except Exception as e:
        raise HTTPException(400, f"That sheet is not readable by link: {e}")
    with db() as con:
        if sid:
            con.execute("insert or replace into settings values('sheet_id', ?)", (sid,))
        else:
            con.execute("delete from settings where key='sheet_id'")
    await state(True)
    return {"sheet_id": sheet_id()}


# ---------- public feeds (CSM crate in game, RLC) ----------
async def public_slots(kind: str) -> list[tuple[dict, sqlite3.Row]]:
    st = await state()
    with db() as con:
        cur = latest_all(con)
    return [(s, cur[s["key"]]) for t in st["tabs"] for s in t["slots"] if s["kind"] == kind and s["key"] in cur]


def plain(text: str, etag: str = "") -> PlainTextResponse:
    return PlainTextResponse(text, headers={"Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=60", **({"ETag": etag} if etag else {})})


@app.get("/public/version")
async def pub_version():
    """Changes whenever any slot changes: poll this, fetch the rest only when it differs."""
    with db() as con:
        r = con.execute("select max(id) m, max(ts) t from versions").fetchone()
    return JSONResponse({"version": r["m"] or 0, "ts": r["t"]}, headers={"Access-Control-Allow-Origin": "*"})


@app.get("/public/loadouts.json")
async def pub_loadouts():
    out = []
    for s, v in await public_slots("cefo"):
        lo, raw = L.parse_export(v["input"])
        out.append({"key": s["key"], "tab": s["tab"].strip(), "unit": s["unit"], "role": s["role"], "version": v["id"], "updated": v["ts"], "loadout": lo, "export": raw})
    return JSONResponse(out, headers={"Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=60"})


@app.get("/public/crate.sqf")
async def pub_crate():
    """Every CEFO slot as one SQF array: [[tab, unit, role, key, loadout], …]. parseSimpleArray reads it in game."""
    rows = []
    for s, v in await public_slots("cefo"):
        lo, _ = L.parse_export(v["input"])
        rows.append("[" + ",".join(L.sqf_str(x) for x in (s["tab"].strip(), s["unit"], s["role"], s["key"])) + "," + json.dumps(lo, separators=(",", ":")) + "]")
    with db() as con:
        ver = con.execute("select max(id) from versions").fetchone()[0] or 0
    return plain("[" + ",\n".join(rows) + "]", f'"v{ver}"')


@app.get("/public/stores.json")
async def pub_stores():
    out = []
    for s, v in await public_slots("stores"):
        out.append({"key": s["key"], "tab": s["tab"].strip(), "unit": s["unit"], "vehicle": s["role"], "version": v["id"], "updated": v["ts"],
                    "items": [[i["c"], i["n"]] for i in json.loads(v["items"])]})
    return JSONResponse(out, headers={"Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=60"})


@app.get("/public/rlc.txt")
async def pub_rlc():
    """Every vehicle with stores as one Ratworks RLC preset import."""
    presets = [(L.rlc_name(re.sub(r"\s*stores\s*", " ", s["tab"], flags=re.I).strip(), "" if s["unit"].lower() == "stores" else s["unit"], s["role"]), json.loads(v["items"]))
               for s, v in await public_slots("stores")]
    return plain(L.rlc_presets(presets))


@app.get("/public/slot/{key}.txt")
async def pub_slot(key: str):
    """The slot's ACE arsenal export (CEFO) or its RLC preset (stores)."""
    s = await slot_or_404(key)
    with db() as con:
        v = latest(con, key)
    if not v:
        raise HTTPException(404, "This slot has no loadout yet")
    if s["kind"] == "cefo":
        return plain(json.dumps(L.parse_export(v["input"])[1], separators=(",", ":")))
    return plain(L.rlc_presets([(L.rlc_name(s["role"]), json.loads(v["items"]))]))


@app.get("/public/slot/{key}.sqf")
async def pub_slot_sqf(key: str):
    s = await slot_or_404(key)
    with db() as con:
        v = latest(con, key)
    if not v or s["kind"] != "stores":
        raise HTTPException(404, "Only vehicle stores have a fill script")
    return plain(L.stores_sqf(s["role"], json.loads(v["items"])))


@app.get("/arma/{name}")
async def arma_file(name: str):
    p = ROOT / "arma" / name
    if not re.fullmatch(r"[\w.-]+\.sqf", name) or not p.exists():
        raise HTTPException(404)
    return plain(p.read_text())
