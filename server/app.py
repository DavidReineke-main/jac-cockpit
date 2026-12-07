"""JAC Admin Cockpit backend.

- Google sign-in identifies the person; a one-time forum login links the Google account to a forum user id.
- The forum user id is looked up in the ORBAT and Course Tracker to find squadron, flight, rank and post.
  That decides what the person can edit.
- The Google Sheets stay the source of truth. The server reads them (so they can be made private later),
  caches them for a few minutes and hands the CSV to signed-in JAC members. The ORBAT is public.
- Entries (staffing, checklists, settings, cycle, access) live in SQLite on the server.

Run:  uvicorn server.app:app --host 127.0.0.1 --port 8080
"""
from __future__ import annotations

import asyncio
import csv
import hashlib
import io
import json
import os
import re
import sqlite3
import threading
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse, Response
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token
from starlette.middleware.sessions import SessionMiddleware

from . import cefo as cefo_mod
from .forum import new_code, profile_contains

ROOT = Path(__file__).resolve().parent.parent
GOOGLE_CLIENT_ID = os.environ.get("GOOGLE_CLIENT_ID", "")
SESSION_SECRET = os.environ.get("SESSION_SECRET", "")
COOKIE_SECURE = os.environ.get("COOKIE_SECURE", "1") == "1"
DB_PATH = os.environ.get("DB_PATH", str(ROOT / "data" / "cockpit.db"))
CACHE_SECONDS = int(os.environ.get("CACHE_SECONDS", "300"))
if not SESSION_SECRET:
    raise SystemExit("Set SESSION_SECRET (a long random string) in the environment")

SHEETS = {
    "orbat": ("1ALQxRZgGtflI0tm2lSOu5JJpt8fazxEu-Of3Q0TRANk", "1323797389"),
    "ua": ("13GOwG_tfkFuXcJt1tMu4f8RNaGRAvTpKhBbYcAqGZzA", "290771582"),
    "roster": ("1GRENwxiY7DC5fLbue12XAeLsa_wsnKCOy3vvGzcY_Ok", "1766701879"),
    "logi": ("17yeIDGcKKAs13syNLe6sg5K-bp4pAMTe-urv2u-vutk", "0"),
    "reinsert": ("1UoaMaeLbR8tPd2YKGLoAhHnZkDz2YAPpcvuES6SK5xY", "234200102"),
    "receipt": ("17yeIDGcKKAs13syNLe6sg5K-bp4pAMTe-urv2u-vutk", "739710028"),
    "limits": ("17yeIDGcKKAs13syNLe6sg5K-bp4pAMTe-urv2u-vutk", "1903594608"),
    "fillin": ("14LvYdQBTecAh_Gs2LRRQoQU78-PHooocRrLKSZ6YALw", "1763742951"),
}
PUBLIC_SHEETS = {"orbat"}
ENTRY_TYPES = {"staffing", "check", "setting", "cycle", "roles", "policy", "assign"}

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(SessionMiddleware, secret_key=SESSION_SECRET, session_cookie="jac_session",
                   max_age=30 * 24 * 3600, same_site="lax", https_only=COOKIE_SECURE)


# ---------- storage ----------
def db():
    Path(DB_PATH).parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(DB_PATH)
    con.execute("create table if not exists links(google_sub text primary key, email text, forum_uid text, forum_display text, linked_at text)")
    con.execute("create table if not exists entries(id integer primary key, ts text, type text, key text, payload text, author_uid text)")
    con.execute("create table if not exists receipts(id text primary key, ts text, mime text, data blob, author_uid text)")
    return con


# ---------- sheets, cached ----------
_cache: dict[str, tuple[float, str]] = {}


_just_sent: dict[str, float] = {}


async def sheet_csv(name: str, max_age: int = CACHE_SECONDS) -> str:
    hit = _cache.get(name)
    if hit and time.time() - hit[0] < max_age:
        return hit[1]
    sid, gid = SHEETS[name]
    async with httpx.AsyncClient(timeout=30, follow_redirects=True) as c:
        r = await c.get(f"https://docs.google.com/spreadsheets/d/{sid}/export", params={"format": "csv", "gid": gid})
    if r.status_code != 200:
        if hit:
            return hit[1]
        raise HTTPException(502, f"Could not read the {name} sheet")
    _cache[name] = (time.time(), r.text)
    return r.text


def squash(s):
    return re.sub(r"\s+", " ", s or "").strip()


async def people() -> list[dict]:
    rows = list(csv.reader(io.StringIO(await sheet_csv("orbat"))))
    out, sq, fl = [], "", ""
    for r in rows[3:]:
        r = r + [""] * 10
        if r[0].strip():
            sq, fl = squash(r[0]), ""
        if r[1].strip():
            fl = squash(r[1])
        if not r[2].strip():
            continue
        uid = re.search(r"user-(\d+)", r[6])
        out.append({"sq": sq, "fl": fl, "name": r[5].strip() or r[2].strip(), "rank": r[4].strip().rstrip("."),
                    "pos": r[8].strip(), "uid": uid.group(1) if uid else None})
    return out


# ---------- roles from the ORBAT ----------
def base_sq(sq):
    return re.sub(r" (Crew |Pilots )?Reserve$", "", sq)


def flight_code(p):
    m = re.match(r"^([ABC]) Flight", p["fl"] or "")
    return "18" + m.group(1) if m else None


CREW_RANKS = {"SuT", "A/SAcr", "SAcr", "FSAcr", "MAcr"}


def duty_holder(flight: str, part: str) -> str:
    con = db()
    row = con.execute("select payload from entries where type='setting' and key=? order by id desc limit 1", (f"duty|{flight}",)).fetchone()
    con.close()
    d = json.loads(row[0]) if row else {}
    return (d or {}).get(part, "")


def roles_for(rows: list[dict]) -> list[dict]:
    """One person can hold several rows (e.g. JAC 2IC and a pilot in C Flight)."""
    roles = []
    for p in rows:
        reserve = p["sq"] != base_sq(p["sq"])
        sq = base_sq(p["sq"])
        if p["sq"] == "JAC HQ":
            roles.append({"scope": "all", "title": p["pos"] or "JAC HQ"})
        elif reserve or sq.startswith("ELOA"):
            roles.append({"scope": "self", "title": "Reserve"})
        elif sq == "No. 18":
            fc = flight_code(p)
            if p["pos"] == "In Command":
                roles.append({"scope": "sq:No. 18", "title": "No. 18 Squadron OC"})
            if p["rank"] == "MAcr":
                roles.append({"scope": "sq:No. 18", "title": "No. 18 Squadron 2IC"})
            if p["rank"] in ("Flt Lt", "Fg Off") and fc:
                roles.append({"scope": f"fl:{fc}", "title": f"No. 18 {fc[-1]} Flight IC"})
            if p["rank"] == "FSAcr" and fc:
                roles.append({"scope": f"fl:{fc}", "title": f"No. 18 {fc[-1]} Flight 2IC"})
            if not any(r["scope"] != "self" for r in roles):
                if p["rank"] in CREW_RANKS and fc:
                    # crew ranks of a flight: the Flight IC can hand them the casualty and reinsert (MERT) reports
                    roles.append({"scope": f"crew:{fc}", "title": f"No. 18 {fc[-1]} Flight aircrew", "rank": p["rank"]})
                else:
                    roles.append({"scope": "self", "title": "No. 18 aircrew"})
        elif sq == "No. 662":
            if p["rank"] in ("Lt", "2Lt"):
                roles.append({"scope": "sq:No. 662", "title": "No. 662 Squadron IC"})
            elif p["rank"] == "SSgt":
                roles.append({"scope": "sq:No. 662", "title": "No. 662 Squadron 2IC"})
            elif p["rank"] == "Sgt":
                roles.append({"scope": "sq:No. 662", "title": "No. 662 Night IC"})
            elif re.search(r"gunner|cpg", p["pos"] or "", re.I):
                # the CPG of the night is the 662 Night IC: staffing and checklist for 662
                roles.append({"scope": "night:662", "title": "No. 662 Night IC (CPG)"})
            else:
                roles.append({"scope": "self", "title": "No. 662"})
        elif sq == "ALIC":
            if p["rank"] == "Sgt" or p["pos"] == "In Command":
                roles.append({"scope": "sq:ALIC", "title": "ALIC Squadron IC"})
            elif p["rank"] == "Cpl":
                roles.append({"scope": "sq:ALIC", "title": "ALIC Squadron 2IC"})
            elif p["pos"] == "JTAC" or p["rank"] == "LCpl":
                # the JTAC of the night runs ALIC: staffing and checklist for ALIC
                roles.append({"scope": "night:ALIC", "title": "ALIC JTAC"})
            else:
                roles.append({"scope": "self", "title": "ALIC"})
    return roles


def can_edit(roles: list[dict], etype: str, key: str) -> bool:
    scopes = {r["scope"] for r in roles}
    if etype == "policy":
        return can_set_policy(roles, key)
    if "all" in scopes:
        return True
    command = [s for s in scopes if s != "self" and not s.startswith(("crew:", "act:"))]
    acting = {s.split(":")[2] for s in scopes if s.startswith("act:")}
    if etype == "check" and not command and acting and (key in acting or key in ("casualty", "fill", "submit", "receipt")):
        # the Night IC or 2IC of a night (set in its staffing) does that night's admin: checklists, reports, receipts
        return True
    if etype == "check" and key == "casualty" and not command:
        # aircrew send the casualty and reinsert report when their Flight IC gave that part to the crew
        return any(duty_holder(s[5:], "casualty") == "Crew" for s in scopes if s.startswith("crew:")) or \
            any(rank_may("18", r.get("rank", ""), "casualty") for r in roles if r["scope"].startswith("crew:"))
    if etype in ("staffing", "assign"):
        unit = key.split("|")[-1]
        if unit in ("662", "ALIC"):
            return "sq:" + SQ_OF_ROLEKEY[unit] in scopes or f"night:{unit}" in scopes
        return f"fl:{unit}" in scopes or "sq:No. 18" in scopes
    if etype == "setting":
        if key.startswith(("posranks|", "sqduty|")):
            return "sq:" + SQ_OF_ROLEKEY.get(key.split("|")[1], "?") in scopes
        if key.startswith("staff|"):
            sq = SQ_OF_ROLEKEY.get(key.split("|")[1])
            return bool(sq) and ("sq:" + sq) in scopes
        if key.startswith(("cas|", "duty|")):
            unit = key.split("|")[1]
            return f"fl:{unit}" in scopes or "sq:No. 18" in scopes
        return "sq:No. 18" in scopes
    if etype == "check":
        return bool(command)
    if etype == "roles":
        return "sq:" + SQ_OF_ROLEKEY.get(key, "?") in scopes
    return False  # cycle: JAC HQ only


SQ_OF_ROLEKEY = {"18": "No. 18", "662": "No. 662", "ALIC": "ALIC"}


# ---------- Night IC / 2IC of No. 18, and positions by rank ----------
def latest_entries(etype: str, prefix: str = "") -> dict:
    with db() as con:
        rows = con.execute("select key, payload from entries where type=? and key like ? order by id", (etype, prefix + "%")).fetchall()
    out = {}
    for k, pl in rows:
        out[k] = json.loads(pl)
    return out


def name_keys(p: dict) -> set[str]:
    k = lambda v: re.sub(r"[^a-z0-9]", "", v.lower())
    return {k(f"{p['rank']}. {p['name']}"), k(p["name"])} - {""}


def split_rank(v: str) -> tuple[str, str]:
    """'AS2. L. Noble' -> ('AS2', 'L. Noble'); a name without a rank -> ('', name). Same rule as splitRank in the page."""
    m = re.match(r"^(.*?)\.?\s+([A-Z]\.\s.*)$", " ".join((v or "").split()))
    return (m.group(1).strip().rstrip("."), m.group(2)) if m else ("", (v or "").strip())


def who_keys(v: str) -> set[str]:
    """Keys of a name as typed in the staffing: with its rank and without (someone may fly with another rank for one night)."""
    k = lambda x: re.sub(r"[^a-z0-9]", "", (x or "").lower())
    return {k(v), k(split_rank(v)[1])} - {""}


def acting_roles(rows: list[dict]) -> list[dict]:
    """Whoever the staffing of a No. 18 night names as Night IC or Night 2IC acts in that post for that night only:
    its admin (checklists, report, casualty and reinsert, receipts), not its staffing or any setting."""
    if not rows:
        return []
    mine = set().union(*(name_keys(p) for p in rows))
    lo, hi = (datetime.now() - timedelta(days=10)).strftime("%Y-%m-%d"), (datetime.now() + timedelta(days=21)).strftime("%Y-%m-%d")
    out = []
    for key, st in latest_entries("staffing").items():
        date, unit = key.split("|")
        if not st or not unit.startswith("18") or not lo <= date <= hi:
            continue
        for f, post in (("ic", "Flight IC"), ("ic2", "Flight 2IC")):
            if who_keys(st.get(f)) & mine:
                out.append({"scope": f"act:{unit}:{date}", "title": f"{'Night IC' if f == 'ic' else 'Night 2IC'}, {unit} {date}", "post": post})
    return out


def only_acting(roles: list[dict], form: str) -> bool:
    """True when nothing but a Night IC/2IC role allows sending this form."""
    plain = [r for r in roles if not r["scope"].startswith("act:")]
    return any(r["scope"].startswith("act:") for r in roles) and not can_edit(plain, "check", form)


# Positions by rank (Setup): which ranks may be put in a position of a unit's staffing. Positions not listed are free
POS_DEFAULT = {
    "18": {"Pilot": ["Sqn Ldr", "Flt Lt", "Fg Off", "Plt Off"],
           "Co-Pilot": ["Sqn Ldr", "Flt Lt", "Fg Off", "Plt Off", "Off Cdt", "MAcr", "FSAcr", "SAcr", "A/SAcr"],
           "Loadmaster": ["Sqn Ldr", "Flt Lt", "Fg Off", "Plt Off", "Off Cdt", "MAcr", "FSAcr", "SAcr", "A/SAcr", "SuT"],
           "Night IC": ["Sqn Ldr", "Flt Lt", "Fg Off", "Plt Off", "MAcr", "FSAcr"],
           "Night 2IC": ["Sqn Ldr", "Flt Lt", "Fg Off", "Plt Off", "Off Cdt", "MAcr", "FSAcr", "SAcr"]},
    "662": {"Pilot": ["Sqn Ldr", "Flt Lt", "Fg Off", "Plt Off", "Lt", "2Lt", "SSgt", "Sgt", "Cpl"],
            "CPG": ["Sqn Ldr", "Flt Lt", "Fg Off", "Plt Off", "Lt", "2Lt", "SSgt", "Sgt", "Cpl", "Air Tpr"]},
    "ALIC": {"JTAC": ["Sqn Ldr", "Sgt", "Cpl", "LCpl"], "FAC": ["Sqn Ldr", "Sgt", "Cpl", "LCpl", "AS2"]},
}


def pos_ranks(unit: str) -> dict:
    k = "18" if unit.startswith("18") else unit
    v = latest_setting(f"posranks|{k}")
    return v if isinstance(v, dict) else POS_DEFAULT.get(k, {})


async def staffing_problems(key: str, st) -> list[str]:
    """Names put in a position their rank does not allow. Names not in the ORBAT can not be checked and pass."""
    if not isinstance(st, dict):
        return []
    unit = key.split("|")[-1]
    allowed = pos_ranks(unit)
    ppl = await people()
    def rank_of(v):
        # ORBAT people only; a rank typed with the name is their rank for this night
        kv = re.sub(r"[^a-z0-9]", "", (v or "").lower())
        hit = [p for p in ppl if kv and kv in name_keys(p)] or [p for p in ppl if who_keys(v) & {re.sub(r"[^a-z0-9]", "", p["name"].lower())}]
        return (split_rank(v)[0] or hit[0]["rank"]) if hit else None
    out = []
    slots = [(s.get("role"), s.get("who")) for c in st.get("crews", []) for s in c.get("slots", [])]
    if unit.startswith("18"):
        slots += [("Night IC", st.get("ic")), ("Night 2IC", st.get("ic2"))]
    for role, who in slots:
        if not who or who == "GAPPED" or role not in allowed:
            continue
        r = rank_of(who)
        if r is not None and r not in allowed[role]:
            out.append(f"{who} ({r or 'no rank'}) may not be {role}")
    return out

# Access by rank (Setup): rows as in the page's RANKS, columns as its PERMS. Older matrices had one Night prep column (6 columns)
RANK_ROWS = {"18": ["Flt Lt", "Flt Lt", "Fg Off", "Plt Off", "Off Cdt", "MAcr", "FSAcr", "SAcr", "A/SAcr"]}
PERM_COL = {"casualty": 5}


def rank_may(unit: str, rank: str, part: str) -> bool:
    """Whether the rank matrix of a squadron gives a rank this Night prep part (only the casualty and reinsert part is used for aircrew)."""
    rows = RANK_ROWS.get(unit, [])
    if rank not in rows:
        return False
    with db() as con:
        row = con.execute("select payload from entries where type='roles' and key=? order by id desc limit 1", (unit,)).fetchone()
    m = json.loads(row[0]) if row else None
    if not isinstance(m, list):
        return False
    r = m[rows.index(rank)] if rows.index(rank) < len(m) else []
    col = PERM_COL[part] if len(r) > 6 else 2
    return bool(r[col]) if col < len(r) else False


async def current(request: Request) -> dict | None:
    s = request.session
    if not s.get("google_sub"):
        return None
    me = {"email": s.get("email"), "name": s.get("gname"), "forum_uid": s.get("forum_uid"), "forum_display": s.get("forum_display")}
    if me["forum_uid"]:
        rows = [p for p in await people() if p["uid"] == me["forum_uid"]]
        me["orbat"] = rows
        me["roles"] = roles_for(rows)
        me["member"] = bool(rows)
        me["policy"] = effective_policy(rows, me["roles"])
        me["roles"] += acting_roles(rows)
    else:
        me["roles"], me["member"], me["policy"] = [], False, EMPTY_POLICY()
    return me


async def require_member(request: Request) -> dict:
    me = await current(request)
    if not me or not me["member"]:
        raise HTTPException(401, "Sign in with Google and the forum first")
    return me


# ---------- auth ----------
@app.get("/api/config")
async def config():
    return {"google_client_id": GOOGLE_CLIENT_ID}


@app.post("/auth/google")
async def auth_google(request: Request):
    body = await request.json()
    try:
        info = id_token.verify_oauth2_token(body.get("credential", ""), google_requests.Request(), GOOGLE_CLIENT_ID)
    except ValueError:
        raise HTTPException(401, "Google sign-in could not be verified")
    request.session.update({"google_sub": info["sub"], "email": info.get("email"), "gname": info.get("name")})
    with db() as con:
        row = con.execute("select forum_uid, forum_display from links where google_sub=?", (info["sub"],)).fetchone()
    if row:
        request.session.update({"forum_uid": row[0], "forum_display": row[1]})
    return await current(request)


@app.post("/auth/forum/start")
async def forum_start(request: Request):
    """Step 1 of linking: the member says which forum profile is theirs and gets a one-time code."""
    if not request.session.get("google_sub"):
        raise HTTPException(401, "Sign in with Google first")
    uid = str((await request.json()).get("uid", ""))
    if not uid.isdigit() or not any(p["uid"] == uid for p in await people()):
        raise HTTPException(400, "Pick yourself from the JAC ORBAT")
    code = new_code()
    request.session.update({"link_uid": uid, "link_code": code, "link_exp": time.time() + 3600})
    return {"code": code, "uid": uid, "editsig": "https://4thib.co.uk/usercp.php?action=editsig"}


@app.post("/auth/forum/check")
async def forum_check(request: Request):
    """Step 2: the code must now be in that member's public forum signature."""
    s = request.session
    if not s.get("google_sub") or not s.get("link_code") or time.time() > s.get("link_exp", 0):
        raise HTTPException(400, "Start again: the code has expired")
    found, display = await profile_contains(s["link_uid"], s["link_code"])
    if not found:
        raise HTTPException(404, "The code is not in your forum signature yet. Save the signature, then check again")
    with db() as con:
        con.execute("insert or replace into links values(?,?,?,?,?)",
                    (s["google_sub"], s.get("email"), s["link_uid"], display, datetime.now(timezone.utc).isoformat()))
    s.update({"forum_uid": s["link_uid"], "forum_display": display})
    for k in ("link_uid", "link_code", "link_exp"):
        s.pop(k, None)
    return await current(request)


if os.environ.get("DEV_LOGIN") == "1":
    @app.get("/auth/dev")
    async def dev_login(request: Request, uid: str):
        """Local testing only: act as the forum user `uid`. Never set DEV_LOGIN on the server."""
        request.session.update({"google_sub": "dev-" + uid, "email": "dev@localhost", "gname": "Dev", "forum_uid": uid, "forum_display": ""})
        return await current(request)


@app.get("/api/forum/status")
async def forum_status(request: Request):
    """The forum parts (attendance tracker, LOAs, patrol reports) need a read-only forum account on the server."""
    await require_member(request)
    return {"configured": bool(os.environ.get("FORUM_USER") and os.environ.get("FORUM_PASSWORD"))}


@app.post("/auth/logout")
async def logout(request: Request):
    request.session.clear()
    return {"ok": True}


@app.get("/api/me")
async def me(request: Request):
    return await current(request) or JSONResponse({"signed_in": False}, status_code=401)


# ---------- data ----------
@app.get("/api/sheet/{name}")
async def sheet(name: str, request: Request, fresh: int = 0):
    if name not in SHEETS:
        raise HTTPException(404)
    if name not in PUBLIC_SHEETS:
        await require_member(request)
    # fresh=1: the refresh button asks Google again, at most every 20 seconds per sheet;
    # right after a form was sent from here, the page checks its responses sheet every second or so
    age = (1 if time.time() - _just_sent.get(name, 0) < 120 else 20) if fresh else CACHE_SECONDS
    return PlainTextResponse(await sheet_csv(name, age), media_type="text/csv", headers={"Cache-Control": "no-store"})


@app.get("/api/entries")
async def entries(request: Request):
    await require_member(request)
    with db() as con:
        rows = con.execute("select ts, type, key, payload from entries where type != 'cefomine' order by id").fetchall()
    return [{"ts": r[0], "type": r[1], "key": r[2], "payload": json.loads(r[3])} for r in rows]


@app.post("/api/entries")
async def add_entry(request: Request):
    me = await require_member(request)
    body = await request.json()
    etype, key, payload = body.get("type"), str(body.get("key", ""))[:100], body.get("payload")
    if etype not in ENTRY_TYPES or not key:
        raise HTTPException(400, "Unknown entry")
    if etype == "setting" and key == "vehlist":
        # the vehicle list (Admin): No. 18 Squadron HQ and JAC HQ
        if not can_vehlist(me):
            raise HTTPException(403, "Only No. 18 Squadron HQ and JAC HQ edit the vehicle list")
        rows = payload.get("rows") if isinstance(payload, dict) else None
        if not isinstance(rows, list) or not all(isinstance(r, dict) and isinstance(r.get("pos", ""), str) for r in rows):
            raise HTTPException(400, "The vehicle list needs rows")
    elif etype == "setting" and key.startswith("esc|"):
        # reminders for overdue admin tasks: the owner's superior (JAC HQ, a Squadron HQ, a Flight IC)
        if not me or not any(r["scope"] == "all" or r["scope"].startswith(("sq:", "fl:")) for r in me.get("roles", [])):
            raise HTTPException(403, "Only those in command note reminders")
    elif etype == "setting" and key == "reminders":
        if not is_jac_hq(me):
            raise HTTPException(403, "Only JAC HQ sets the reminders")
    elif etype == "setting" and key == "presets":
        # the RLC presets (Admin): JAC HQ
        if not is_jac_hq(me):
            raise HTTPException(403, "Only JAC HQ edits the RLC presets")
        if not isinstance(payload, dict) or not isinstance(payload.get("list"), list):
            raise HTTPException(400, "The presets need a list")
    elif etype == "setting" and key.startswith("presetreq|"):
        # a change request for a preset No. 18 Squadron HQ may ask for (the Chinook); JAC HQ approves or rejects it
        pid = key.split("|", 1)[1]
        target = next((x for x in (await preset_list())[0] if x["id"] == pid), None)
        if not target:
            raise HTTPException(404, "No such preset")
        if not (is_jac_hq(me) or (can_vehlist(me) and target.get("req18"))):
            raise HTTPException(403, "Only No. 18 Squadron HQ asks for changes to this preset")
    elif etype == "setting" and key.startswith(("helmetowner|", "allowedwear|")):
        if not can_fix(me):
            raise HTTPException(403, "Only the Squadron HQs and JAC HQ set helmets and uniforms")
    elif etype == "setting" and key.startswith(("stnight|", "stspawn|", "crreq|")):
        # a night's stores: Squadron HQs and JAC HQ
        if not can_fix(me):
            raise HTTPException(403, "Only the Squadron HQs and JAC HQ set the stores")
    elif etype == "setting" and (key == "cefoaccess" or key.startswith("cefofix|")):
        if not (can_fix(me) if key.startswith("cefofix|") else is_hq(me["roles"])):
            raise HTTPException(403, "You do not have access to the arsenal matching")
    elif not can_edit(me["roles"], etype, key):
        raise HTTPException(403, "Your post does not allow this change")
    if etype in me["policy"]["deny"]:
        raise HTTPException(403, "Your rules do not allow this change")
    if etype == "policy":
        payload = clean_policy(payload)
    if etype == "staffing":
        bad = await staffing_problems(key, payload)
        if bad:
            raise HTTPException(422, "; ".join(bad[:3]))
    if etype == "setting" and key.startswith("cefofix|"):
        _review["list"] = None
    text = json.dumps(payload)
    if len(text) > 20000:
        raise HTTPException(413, "Entry too large")
    ts = datetime.now(timezone.utc).isoformat()
    with db() as con:
        con.execute("insert into entries(ts, type, key, payload, author_uid) values(?,?,?,?,?)", (ts, etype, key, text, me["forum_uid"]))
    return {"ts": ts}


# ---------- Google Forms, filled in for the member ----------
FORMS = {
    "fill": {
        "url": "https://docs.google.com/forms/d/e/1FAIpQLSfXKIxywpt97-TY4RPfiEkRkHPpJabPV4M0RmwbuXVIiL7Ifg/formResponse",
        "text": {"name": "1876135253"}, "date": {"date": "1326947495"},
        "choice": {"from": "293136886", "at": "913791023"},
    },
    "casualty": {
        "url": "https://docs.google.com/forms/d/e/1FAIpQLSdHsV35pUvlcA_JDBtQF_2Med0P3qi8ufe6f15LLgDjmTbneQ/formResponse",
        "text": {"reinserts": "1253510634", "extracted": "2053816079"}, "date": {"date": "1126736519"},
        "choice": {"day": "372906925", "call": "532773424"},
    },
}
FORM_CHOICES = {
    "fill": {
        "from": ["1 Platoon", "2 Platoon", "3 Platoon", "4 Platoon", "5 Platoon", "6 Platoon", "7 Platoon", "1 Troop", "9 Platoon", "JAC", "3 MED", "12 MI", "Coy HQ/BGHQ", "ARC 1/ELOA"],
        "at": ["1 Platoon", "2 Platoon", "3 Platoon", "4 Platoon", "5 Platoon", "6 Platoon", "7 Platoon", "1 Troop", "9 Platoon", "JAC", "3 MED", "Coy HQ/BGHQ", "J2 (32 MI)", "12 MI"],
    },
    "casualty": {"day": ["Saturday", "Sunday", "Wednesday"], "call": ["Vortex 1-1", "Vortex 1-2"]},
}


_submit_lock = threading.Lock()


@app.post("/api/submit/{form}")
async def submit_form(form: str, request: Request):
    me = await require_member(request)
    spec = FORMS.get(form)
    if not spec:
        raise HTTPException(404)
    if not can_edit(me["roles"], "check", form) or "submit" in me["policy"]["deny"]:
        raise HTTPException(403, "Your post does not allow this")
    body = await request.json()
    data: dict[str, str] = {}
    try:
        d = datetime.strptime(str(body.get("date", "")), "%Y-%m-%d")
    except ValueError:
        raise HTTPException(400, "Date must be YYYY-MM-DD")
    if only_acting(me["roles"], form) and d.strftime("%Y-%m-%d") not in {r["scope"].split(":")[2] for r in me["roles"] if r["scope"].startswith("act:")}:
        raise HTTPException(403, "As Night IC or 2IC you send this only for your night")
    if abs((datetime.now() - d).days) > 60:
        raise HTTPException(400, "Date is too far from today")
    fid = spec["date"]["date"]
    data.update({f"entry.{fid}_year": str(d.year), f"entry.{fid}_month": str(d.month), f"entry.{fid}_day": str(d.day)})
    for key, fid in spec["choice"].items():
        v = str(body.get(key, ""))
        if v not in FORM_CHOICES[form][key]:
            raise HTTPException(400, f"Invalid {key}")
        data[f"entry.{fid}"] = v
    for key, fid in spec["text"].items():
        v = str(body.get(key, "")).strip()
        if not v or len(v) > 60 or (form == "casualty" and not v.isdigit()):
            raise HTTPException(400, f"Invalid {key}")
        data[f"entry.{fid}"] = v
    if form == "fill":
        # one fill-in per person and night, whatever units were picked
        fingerprint = "fill|" + squash(str(body.get("name", ""))).lower() + "|" + d.date().isoformat()
    else:
        fingerprint = form + "|" + json.dumps(sorted(data.items()))
    ts = datetime.now(timezone.utc).isoformat()
    # the row is claimed before Google is asked, so a double click or two people at once cannot send it twice
    with _submit_lock:
        with db() as con:
            if con.execute("select 1 from entries where type='submit' and key=?", (fingerprint,)).fetchone():
                raise HTTPException(409, "This was already sent from the cockpit")
            con.execute("insert into entries(ts, type, key, payload, author_uid) values(?,?,?,?,?)", (ts, "submit", fingerprint, json.dumps(body), me["forum_uid"]))
    try:
        async with httpx.AsyncClient(timeout=30, follow_redirects=True) as c:
            r = await c.post(spec["url"], data=data)
        ok = r.status_code == 200
    except httpx.HTTPError:
        ok = False
    if not ok:
        with db() as con:
            con.execute("delete from entries where type='submit' and key=?", (fingerprint,))
        raise HTTPException(502, "Google did not accept the form")
    # the cached responses no longer hold everything: the next read asks Google
    sheet_key = {"fill": "fillin", "casualty": "reinsert"}.get(form)
    if sheet_key:
        _cache.pop(sheet_key, None)
        _just_sent[sheet_key] = time.time()
    if form == "fill":
        # remember where this person comes from, for the next time (reserves and outsiders are not in our ORBAT)
        with db() as con:
            con.execute("insert into entries(ts, type, key, payload, author_uid) values(?,?,?,?,?)",
                        (ts, "setting", "fillfrom|" + squash(str(body.get("name", ""))).lower(), json.dumps(str(body.get("from", ""))), me["forum_uid"]))
    return {"ts": ts}



# ---------- rules: what people below a post may do or must do ----------
TIER = {"self": 1, "fl": 2, "sq": 3}
POLICY_UNITS = {"No. 18", "No. 662", "ALIC", "18A", "18B", "18C"}
DENIABLE = {"check", "submit", "receipt", "staffing", "setting", "roles"}
PAGES = {"orbat", "admin", "prep", "loa", "setup", "admin.cycle", "admin.nights", "admin.fillins", "admin.roster", "admin.vehicles", "admin.presets"}
EVERY = {"night", "week", "once"}


def EMPTY_POLICY():
    return {"deny": [], "hide": [], "tasks": [], "integrations": [], "note": ""}


def role_tier(scope: str) -> int:
    return 4 if scope == "all" else 3 if scope.startswith("sq:") else 2 if scope.startswith(("fl:", "night:")) else 1


def covers(roles: list[dict], unit: str) -> bool:
    sc = {r["scope"] for r in roles}
    if "all" in sc:
        return True
    if unit.startswith("18"):
        return "sq:No. 18" in sc or "fl:" + unit in sc
    return "sq:" + unit in sc or "night:" + unit in sc


def can_set_policy(roles: list[dict], key: str) -> bool:
    tier, _, unit = key.partition(":")
    if tier not in TIER or max((role_tier(r["scope"]) for r in roles), default=0) <= TIER[tier]:
        return False
    if not unit:
        return any(r["scope"] == "all" for r in roles)
    return unit in POLICY_UNITS and covers(roles, unit)


def latest_policies() -> dict[str, dict]:
    with db() as con:
        rows = con.execute("select key, payload from entries where type='policy' order by id").fetchall()
    return {k: json.loads(p) for k, p in rows}


def policy_for(tiers: set[str], units: set[str]) -> dict:
    pols = latest_policies()
    out = EMPTY_POLICY()
    for t in ("sq", "fl", "self"):
        if t not in tiers:
            continue
        for key in [t] + [f"{t}:{u}" for u in sorted(units)]:
            p = pols.get(key)
            if not p:
                continue
            out["deny"] = sorted(set(out["deny"]) | set(p.get("deny", [])))
            out["hide"] = sorted(set(out["hide"]) | set(p.get("hide", [])))
            have = {x["id"] for x in out["tasks"]}
            out["tasks"] += [x for x in p.get("tasks", []) if x["id"] not in have]
            have = {x["id"] for x in out["integrations"]}
            out["integrations"] += [x for x in p.get("integrations", []) if x["id"] not in have]
            if p.get("note"):
                out["note"] = p["note"]
    return out


def effective_policy(rows: list[dict], roles: list[dict]) -> dict:
    units = set()
    for p in rows:
        units.add(base_sq(p["sq"]))
        fc = flight_code(p)
        if fc:
            units.add(fc)
    names = {1: "self", 2: "fl", 3: "sq"}
    top = max((role_tier(r["scope"]) for r in roles), default=0)
    return policy_for({names[top]} if top in names else set(), units)


def _str(v, n):
    return str(v or "").strip()[:n]


def _google_url(u: str, kind: str) -> str:
    m = re.match(r"^https://docs\.google\.com/(forms|spreadsheets)/", str(u))
    if not m or (kind == "form") != (m.group(1) == "forms"):
        raise HTTPException(400, "Only Google Forms and Sheets links are allowed")
    return str(u)[:400]


def clean_policy(p) -> dict:
    if not isinstance(p, dict):
        raise HTTPException(400, "Rules must be an object")
    out = EMPTY_POLICY()
    out["deny"] = sorted({d for d in p.get("deny", []) if d in DENIABLE})
    out["hide"] = sorted({d for d in p.get("hide", []) if d in PAGES})
    out["note"] = _str(p.get("note"), 300)
    ids = set()
    for it in (p.get("integrations") or [])[:20]:
        iid = re.sub(r"[^a-z0-9-]", "", _str(it.get("id"), 30).lower()) or "i" + str(len(ids) + 1)
        kind = it.get("kind")
        if kind not in ("form", "sheet") or iid in ids:
            continue
        ids.add(iid)
        x = {"id": iid, "kind": kind, "title": _str(it.get("title"), 80) or iid, "url": _google_url(it.get("url"), kind)}
        sc = it.get("schema")
        if kind == "form" and isinstance(sc, dict):
            if not re.fullmatch(r"https://docs\.google\.com/forms/d/e/[\w-]+/formResponse", str(sc.get("action", ""))):
                raise HTTPException(400, "Form action is not a Google Forms address")
            fields = []
            for f in (sc.get("fields") or [])[:30]:
                if f.get("type") not in ("text", "choice", "date") or not re.fullmatch(r"\d{1,12}", str(f.get("entry", ""))):
                    raise HTTPException(400, "Form field not supported")
                fields.append({"key": "f" + str(f["entry"]), "entry": str(f["entry"]), "type": f["type"], "label": _str(f.get("label"), 120),
                               "required": bool(f.get("required")), "options": [_str(o, 100) for o in (f.get("options") or [])[:60]]})
            x["schema"] = {"action": sc["action"], "fields": fields}
        out["integrations"].append(x)
    tids = set()
    for t in (p.get("tasks") or [])[:30]:
        tid = re.sub(r"[^a-z0-9-]", "", _str(t.get("id"), 30).lower()) or "t" + str(len(tids) + 1)
        if tid in tids or not _str(t.get("title"), 100):
            continue
        tids.add(tid)
        url = _str(t.get("url"), 300)
        if url and not re.match(r"^https?://", url):
            url = ""
        out["tasks"].append({"id": tid, "title": _str(t.get("title"), 100), "note": _str(t.get("note"), 300), "integration": _str(t.get("integration"), 30),
                             "url": url, "every": t.get("every") if t.get("every") in EVERY else "week", "required": bool(t.get("required"))})
    return out


async def inspect_form(url: str) -> dict:
    if not re.match(r"^https://(docs\.google\.com/forms/|forms\.gle/)", url):
        raise HTTPException(400, "Paste a Google Forms link")
    async with httpx.AsyncClient(timeout=30, follow_redirects=True) as c:
        r = await c.get(url)
    m = re.match(r"^https://docs\.google\.com/forms/d/e/([\w-]+)/", str(r.url))
    d = re.search(r"FB_PUBLIC_LOAD_DATA_\s*=\s*(.*?);\s*</script>", r.text, re.S)
    if not m or not d:
        raise HTTPException(400, "This form is not public or cannot be read (sign-in required forms do not work)")
    data = json.loads(d.group(1))
    fields, unsupported = [], []
    for it in data[1][1] or []:
        title, typ, ent = it[1] or "", it[3], (it[4] or [None])[0]
        if not ent:
            continue
        kind = {0: "text", 1: "text", 2: "choice", 3: "choice", 9: "date"}.get(typ)
        if not kind:
            unsupported.append(title)
            continue
        fields.append({"key": "f" + str(ent[0]), "entry": str(ent[0]), "type": kind, "label": title, "required": bool(ent[2]),
                       "options": [o[0] for o in (ent[1] or [])] if kind == "choice" else []})
    base = f"https://docs.google.com/forms/d/e/{m.group(1)}"
    return {"title": data[3] if len(data) > 3 and isinstance(data[3], str) else "", "url": base + "/viewform",
            "schema": {"action": base + "/formResponse", "fields": fields}, "unsupported": unsupported}


@app.post("/api/integration/inspect")
async def integration_inspect(request: Request):
    me = await require_member(request)
    if max((role_tier(r["scope"]) for r in me["roles"]), default=0) < 2:
        raise HTTPException(403, "Your post does not allow this")
    body = await request.json()
    return await inspect_form(str(body.get("url", "")).strip())


@app.post("/api/integration/submit")
async def integration_submit(request: Request):
    me = await require_member(request)
    if "submit" in me["policy"]["deny"]:
        raise HTTPException(403, "Your rules do not allow this")
    body = await request.json()
    integ = next((i for i in me["policy"]["integrations"] if i["id"] == body.get("id") and i.get("schema")), None)
    if not integ:
        raise HTTPException(404, "This form is not assigned to you")
    vals = body.get("values") or {}
    data: dict[str, str] = {}
    for f in integ["schema"]["fields"]:
        v = str(vals.get(f["key"], "")).strip()
        if not v:
            if f["required"]:
                raise HTTPException(400, f"{f['label']} is needed")
            continue
        if f["type"] == "choice" and v not in f["options"]:
            raise HTTPException(400, f"Invalid {f['label']}")
        if f["type"] == "text" and len(v) > 400:
            raise HTTPException(400, f"{f['label']} is too long")
        if f["type"] == "date":
            try:
                d = datetime.strptime(v, "%Y-%m-%d")
            except ValueError:
                raise HTTPException(400, f"{f['label']} must be a date")
            data.update({f"entry.{f['entry']}_year": str(d.year), f"entry.{f['entry']}_month": str(d.month), f"entry.{f['entry']}_day": str(d.day)})
        else:
            data[f"entry.{f['entry']}"] = v
    async with httpx.AsyncClient(timeout=30, follow_redirects=True) as c:
        r = await c.post(integ["schema"]["action"], data=data)
    if r.status_code != 200:
        raise HTTPException(502, "Google did not accept the form")
    ts = datetime.now(timezone.utc).isoformat()
    with db() as con:
        con.execute("insert into entries(ts, type, key, payload, author_uid) values(?,?,?,?,?)", (ts, "submit", "custom|" + integ["id"] + "|" + ts, json.dumps(body), me["forum_uid"]))
    return {"ts": ts}


@app.get("/api/policy/preview")
async def policy_preview(request: Request, tier: str, units: str = ""):
    """What a lower post sees, so a superior can check the result before saving."""
    me = await require_member(request)
    us = {u for u in units.split(",") if u}
    top = max((role_tier(r["scope"]) for r in me["roles"]), default=0)
    if tier not in TIER or top <= TIER[tier] or not us <= POLICY_UNITS or (us and not any(covers(me["roles"], u) for u in us)) or (not us and top < 4):
        raise HTTPException(403, "You can only look at posts below yours")
    return policy_for({tier}, us)


NLP_PROMPT = """You turn an instruction from a unit commander into a rule set for a squadron admin web app. Answer with ONE JSON object and nothing else.
Schema:
{"deny": [subset of "check","submit","receipt","staffing","setting","roles"],  // actions the people below are NOT allowed to do
 "hide": [subset of "orbat","admin","prep","loa","setup"],                       // pages hidden for them
 "note": "short message shown to them, or empty",
 "integrations": [{"id":"short-id","kind":"form"|"sheet","title":"...","url":"https://docs.google.com/..."}],
 "tasks": [{"id":"short-id","title":"what they must do","note":"details","integration":"id of an integration or empty","url":"optional link","every":"night"|"week"|"once","required":true|false}]}
Only use links that appear in the instruction or the current rules. Never invent URLs. Keep what the current rules already contain unless the instruction changes it.
"""


@app.post("/api/policy/draft")
async def policy_draft(request: Request):
    import asyncio
    me = await require_member(request)
    if max((role_tier(r["scope"]) for r in me["roles"]), default=0) < 3:
        raise HTTPException(403, "Only squadron leads and above can use this")
    body = await request.json()
    text = _str(body.get("text"), 3000)
    if not text:
        raise HTTPException(400, "Write what should change")
    prompt = f"{NLP_PROMPT}\nCurrent rules:\n{json.dumps(body.get('current') or EMPTY_POLICY())[:6000]}\n\nInstruction:\n{text}\n"
    proc = await asyncio.create_subprocess_exec("sudo", "-n", "/usr/local/bin/jac-nlp", stdin=asyncio.subprocess.PIPE,
                                                stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL)
    try:
        out, _ = await asyncio.wait_for(proc.communicate(prompt.encode()), 100)
    except asyncio.TimeoutError:
        proc.kill()
        raise HTTPException(504, "The assistant took too long")
    m = re.search(r"\{.*\}", out.decode("utf-8", "replace"), re.S)
    try:
        draft = clean_policy(json.loads(m.group(0)))
    except (AttributeError, ValueError):
        raise HTTPException(502, "The assistant did not return usable rules, try wording it differently")
    for i in draft["integrations"]:
        if i["kind"] == "form" and not i.get("schema"):
            try:
                i["schema"] = (await inspect_form(i["url"]))["schema"]
            except HTTPException:
                pass
    return draft


RECEIPT_TYPES = {"image/webp": (b"RIFF", "webp"), "image/png": (b"\x89PNG", "png")}


@app.post("/api/receipt")
async def upload_receipt(request: Request):
    me = await require_member(request)
    if not can_edit(me["roles"], "check", "receipt") or "receipt" in me["policy"]["deny"]:
        raise HTTPException(403, "Your post does not allow this")
    mime = request.headers.get("content-type", "").split(";")[0].strip()
    if mime not in RECEIPT_TYPES:
        raise HTTPException(415, "Use WebP or PNG")
    data = await request.body()
    if not 100 < len(data) <= 150_000 or not data.startswith(RECEIPT_TYPES[mime][0]):
        raise HTTPException(400, "Not a valid receipt image")
    rid = hashlib.sha256(data).hexdigest()[:16]
    with db() as con:
        con.execute("insert or ignore into receipts(id, ts, mime, data, author_uid) values(?,?,?,?,?)",
                    (rid, datetime.now(timezone.utc).isoformat(), mime, data, me["forum_uid"]))
    return {"path": f"/r/{rid}.{RECEIPT_TYPES[mime][1]}"}


@app.get("/r/{rid}.{ext}")
async def get_receipt(rid: str, ext: str):
    """Public on purpose: the forum loads receipt images from here. Ids are unguessable hashes."""
    if not re.fullmatch(r"[0-9a-f]{16}", rid):
        raise HTTPException(404)
    with db() as con:
        row = con.execute("select mime, data from receipts where id=?", (rid,)).fetchone()
    if not row or RECEIPT_TYPES[row[0]][1] != ext:
        raise HTTPException(404)
    return Response(row[1], media_type=row[0], headers={"Cache-Control": "public, max-age=31536000, immutable"})


# ---------- CEFO loadouts and vehicle stores ----------
_cefo_built: dict = {}
_cefo_tabs: dict = {"sid": None, "at": 0.0, "tabs": []}


def cefo_sid() -> str:
    """The spreadsheet behind the CEFO link in Setup, else the known one."""
    con = db()
    row = con.execute("select payload from entries where type='setting' and key='cefo' order by id desc limit 1").fetchone()
    con.close()
    url = json.loads(row[0]) if row else ""
    m = re.search(r"/d/([A-Za-z0-9_-]{20,})", url if isinstance(url, str) else "")
    return m.group(1) if m else cefo_mod.CEFO_SHEET


async def cefo_tabs() -> tuple[str, list[dict]]:
    """The spreadsheet's tabs (name, gid) from its htmlview page, cached for 10 minutes."""
    sid = cefo_sid()
    if _cefo_tabs["sid"] != sid or time.time() - _cefo_tabs["at"] > 600:
        tabs = []
        try:
            async with httpx.AsyncClient(timeout=30, follow_redirects=True) as c:
                h = (await c.get(f"https://docs.google.com/spreadsheets/d/{sid}/htmlview")).text
            for name, g in re.findall(r'\{name: "([^"]+)", pageUrl: "[^"]*gid=(\d+)', h):
                name = name.replace("\\/", "/")
                try:
                    name = name.encode().decode("unicode_escape").encode("latin-1").decode("utf-8")
                except UnicodeError:
                    name = name.encode().decode("unicode_escape")
                tabs.append({"gid": g, "name": " ".join(name.split())})
        except httpx.HTTPError:
            pass
        if tabs or _cefo_tabs["sid"] != sid:
            _cefo_tabs.update(sid=sid, at=time.time(), tabs=tabs)
    return sid, _cefo_tabs["tabs"]


async def cefo_source(kind: str, tab: str) -> tuple[str, dict, list[dict]]:
    """Sheet key, chosen tab and all tabs of a kind: 'cefo' (names with CEFO) or 'stores' (names with STORES).
    The default is the JAC & 3 MED tab of that kind; without a tab list only the known JAC tabs work."""
    sid, tabs = await cefo_tabs()
    rx = cefo_mod.TAB_KIND[kind]
    mine = [t for t in tabs if rx.search(t["name"]) and not cefo_mod.TAB_SKIP.search(t["name"])]
    if not mine and sid == cefo_mod.CEFO_SHEET:
        mine = [{"gid": cefo_mod.DEFAULT_GID[kind], "name": cefo_mod.DEFAULT_NAME[kind]}]
    if not mine:
        raise HTTPException(502, "Could not read the CEFO tabs")
    default = next((t for t in mine if cefo_mod.TAB_NAME.search(t["name"])), mine[0])
    if tab and not any(t["gid"] == tab for t in mine):
        raise HTTPException(404, "No such tab")
    pick = next(t for t in mine if t["gid"] == tab) if tab else default
    key = f"cefo:{pick['gid']}"
    if SHEETS.get(key) != (sid, pick["gid"]):
        SHEETS[key] = (sid, pick["gid"])
        _cache.pop(key, None)
    return key, {**pick, "default": pick is default}, mine


async def cefo_answer(kind: str, tab: str, fresh: int, fixed: bool = True, night: str = ""):
    key, pick, tabs = await cefo_source(kind, tab)
    text = await sheet_csv(key, 20 if fresh else CACHE_SECONDS)
    stamp = (hashlib.sha1(text.encode()).hexdigest(), cefo_mod.CATALOG.stat().st_mtime if cefo_mod.CATALOG.exists() else 0,
             cefo_mod.ALIASES.stat().st_mtime, cefo_mod.allowed()["mtime"], cefo_mod.INFO.stat().st_mtime if cefo_mod.INFO.exists() else 0)
    hit = _cefo_built.get((kind, key))
    if not hit or hit[0] != stamp:
        out = cefo_mod.build(text) if kind == "cefo" else cefo_mod.build_stores(text)
        sid, gid = SHEETS[key]
        out["sheet"] = f"https://docs.google.com/spreadsheets/d/{sid}/edit#gid={gid}"
        hit = _cefo_built[(kind, key)] = (stamp, out)
    out = apply_fixes(hit[1], all_fixes()) if fixed else hit[1]
    extra = {}
    if kind == "cefo":
        # what each unit may wear (Setup): {"helmet": {unit: [classes]}, "uniform": {...}}
        extra["wear"] = {k: latest_setting("allowedwear|" + k) or {} for k in ("helmet", "uniform", "vest", "backpack", "beret", "rank")}
    if kind == "cefo" and out.get("helmets"):
        owners = await helmet_owners(out["helmets"])
        extra["helmets"] = [{**h, **owners.get(h["c"], {})} for h in out["helmets"]]
    if kind == "stores":
        # what is set for this tab, for everyone: per vehicle its identifier, picks and lines left out.
        # One set per tab; the A/B Coy tab has one for A Coy and one for B Coy ('night' is the company asked for)
        # every stores vehicle needs an identifier for its RLC preset: a column without that line in the sheet
        # (the Chinook) gets one here, with the identifiers the other columns offer
        alts = next((ln.get("alts") for v in out["vehicles"] for ln in v["lines"] if ln.get("ident") and ln.get("alts")), None)
        if alts:
            out = {**out, "vehicles": [v if any(ln.get("ident") for ln in v["lines"]) else
                                       {**v, "lines": v["lines"] + [{"text": "Vehicle identifier", "qty": 1, "opts": [], "alts": alts, "ident": True, "added": True}]}
                                       for v in out["vehicles"]]}
        cs = night_coys(pick["name"])
        key = (night if night in cs else cs[0]) if cs else "std"
        extra["night"] = {"date": key, "coys": cs, **night_setting(pick["gid"], cs, key)}
        extra["spawn"] = await spawn_answer(pick, out["vehicles"])
    return JSONResponse({**out, "tab": pick, "tabs": tabs, **extra}, headers={"Cache-Control": "no-store"})


# the 4IB vehicle list (a Google Doc): which vehicle each position of a company drives; the source of truth for the Stores
VEHICLE_DOC = os.environ.get("VEHICLE_DOC", "1hR_FzcRtCEHDEwMqbnLI0dXo_dDfQ-fnsL3wSMKi5WA")
_vdoc: dict = {"at": 0.0, "rows": None}


async def vehicle_rows(max_age: int = CACHE_SECONDS) -> tuple[list[dict], str]:
    """The vehicle list: as edited in the cockpit (Admin, setting 'vehlist'); until then as read from the Google Doc."""
    own = latest_setting("vehlist")
    if isinstance(own, dict) and isinstance(own.get("rows"), list):
        return [dict(r) for r in own["rows"]], "cockpit"
    return [dict(r) for r in await vehicle_doc(max_age)], "doc"


async def vehicle_doc(max_age: int = CACHE_SECONDS) -> list[dict]:
    if _vdoc["rows"] is not None and time.time() - _vdoc["at"] < max_age:
        return _vdoc["rows"]
    try:
        async with httpx.AsyncClient(timeout=30, follow_redirects=True) as c:
            r = await c.get(f"https://docs.google.com/document/d/{VEHICLE_DOC}/export", params={"format": "txt"})
        if r.status_code == 200 and "text/plain" in r.headers.get("content-type", ""):
            _vdoc.update(at=time.time(), rows=cefo_mod.parse_vehicle_doc(r.content.decode("utf-8-sig", "replace")))
    except httpx.HTTPError:
        pass
    return _vdoc["rows"] or []


def night_coys(name: str) -> list[str]:
    """Stores tabs whose identifiers differ per company (per night): A/B Coy tab A and B, FSG A, B and C; others one set."""
    if re.search(r"\bA\s*/\s*B\b", name, re.I):
        return ["A", "B"]
    if re.search(r"\bFSG\b", name, re.I):
        return ["A", "B", "C"]
    return []


def night_setting(gid: str, coys: list[str], coy: str | None) -> dict:
    key = (coy if coy in coys else coys[0]) if coys else "std"
    # a tab that got per-company identifiers later keeps its one earlier set until the company has its own
    return latest_setting(f"stnight|{gid}|{key}") or (latest_setting(f"stnight|{gid}|std") if coys else None) or {}


def coys_of_tab(name: str) -> list[str] | None:
    """The companies a stores tab is for: 'A/B Coy Stores' -> A/B Coy, 'C Coy Stores' -> C Coy, others (FSG, JAC) -> all."""
    m = re.match(r"^\s*([A-Z](?:\s*/\s*[A-Z])*)\s+Coy\b", name, re.I)
    return [m.group(1).replace(" ", "").upper() + " Coy"] if m else None


# ---------- RLC presets ----------
# kept in the cockpit (setting 'presets', JAC HQ); until first saved, read from the presets document (an RLC export string)
PRESETS_DOC = os.environ.get("PRESETS_DOC", "1mQXzCMVT3P5k_FKcMgrLK-TJd7bZLdGtR03osHJ59AA")
_pdoc: dict = {"at": 0.0, "text": None}


def parse_rlc(text: str) -> list[dict]:
    """'RLC-presets!^Name!class!qty!...' -> [{name, items: [[class, qty]]}]"""
    parts = text.strip().lstrip("\ufeff").split("!")
    out, i = [], 1 if parts and parts[0].strip().lower() == "rlc-presets" else 0
    while i < len(parts):
        x = parts[i].strip()
        if x.startswith("^"):
            out.append({"name": x[1:].strip(), "items": []})
            i += 1
            continue
        if out and x and i + 1 < len(parts):
            try:
                out[-1]["items"].append([x, int(float(parts[i + 1]))])
            except ValueError:
                pass
        i += 2
    return out


def preset_id(name: str, taken: set) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") or "preset"
    k, n = base, 2
    while k in taken:
        k, n = f"{base}-{n}", n + 1
    taken.add(k)
    return k


async def preset_list() -> tuple[list[dict], str]:
    own = latest_setting("presets")
    if isinstance(own, dict) and isinstance(own.get("list"), list):
        return own["list"], "cockpit"
    if _pdoc["text"] is None or time.time() - _pdoc["at"] > CACHE_SECONDS:
        try:
            async with httpx.AsyncClient(timeout=30, follow_redirects=True) as c:
                r = await c.get(f"https://docs.google.com/document/d/{PRESETS_DOC}/export", params={"format": "txt"})
            if r.status_code == 200 and "text/plain" in r.headers.get("content-type", ""):
                _pdoc.update(at=time.time(), text=r.content.decode("utf-8-sig", "replace"))
        except httpx.HTTPError:
            pass
    taken: set = set()
    out = [{"id": preset_id(p["name"], taken), "col": None, "req18": bool(re.search(r"chinook", p["name"], re.I)),
            "sheet": bool(re.search(r"chinook", p["name"], re.I)), **p}
           for p in parse_rlc(_pdoc["text"] or "")]
    # not saved in the cockpit yet: link each preset to its stores column by name, so the Stores page shows its vehicle
    # (spawn) and the RLC export adds its identifier (the same guess the Setup editor prefills)
    cols = await stores_columns()
    for p in out:
        p["col"] = p["col"] or guess_col(p["name"], cols)
    return out, "doc"


_PR_ALIAS = {"plt": "platoon", "sgt": "sergeant", "coy": "coy", "mech": "mechanised section commanders", "guns": "fsg",
             "med": "med medical company", "cqms": "cqsm cqms", "csm": "csm company sergeant major", "chinook": "chinook"}
_PR_STOP = {"stores", "no", "boxes", "the", "of", "vehicle", "1", "2", "3", "7", "/"}


def _pr_words(t: str) -> set[str]:
    ws = re.sub(r"[^a-z0-9/ ]+", " ", t.lower().replace("3med", "3 med")).split()
    return {x for w in ws for x in [w, *_PR_ALIAS.get(w, "").split()] if x and x not in _PR_STOP}


def guess_col(name: str, cols: list[tuple[str, str]]) -> str | None:
    """A preset's name to a stores column ('A/B COY PLT SGT' -> A/B Coy Stores, Platoon Sgt); as prGuess in the page."""
    want = _pr_words(name)
    best, score = None, 0.0
    for key, words in cols:
        sc = len(want & _pr_words(words)) / len(want) if want else 0
        if sc > score:
            best, score = key, sc
    return best if score >= 0.6 else None


async def stores_columns() -> list[tuple[str, str]]:
    """Every stores column (FSG crates left out) as (gid|vk, words): tab, position in the vehicle list, the sheet's words."""
    cache: dict = {}
    first = await stores_of("", cache)
    out, seen = [], set()
    for t in (first or {}).get("tabs") or []:
        st = await stores_of(t["gid"], cache)
        if not st:
            continue
        veh = (st.get("spawn") or {}).get("veh") or {}
        for n, v in enumerate(st["vehicles"]):
            if re.search(r"ammo\s*/\s*equipment|^crates$", f"{v['role']} {v['unit']}", re.I) or re.match(r"^crates$", v["unit"], re.I):
                continue
            vk = f"{n}|{v['unit']} / {v['role']}"
            key = f"{t['gid']}|{vk}"
            if key in seen:
                continue
            seen.add(key)
            pos = (veh.get(vk) or {}).get("pos")
            dup = pos and any(k != vk and (x or {}).get("pos") == pos for k, x in veh.items())
            sheet = " / ".join(x for x in ("" if re.match(r"^stores$", v["unit"], re.I) else v["unit"], v["role"]) if x)
            out.append((key, f"{t['name']} {pos if pos and not dup else v['role']} {sheet}"))
    return out


def sheet_items(stores: dict, vk: str) -> list[list]:
    """What the stores sheet puts in a column: each matched line's class (the fix or the matcher's first) and count;
    identifiers and lines that are no inventory item left out."""
    v = next((v for n, v in enumerate(stores["vehicles"]) if f"{n}|{v['unit']} / {v['role']}" == vk), None)
    out: dict = {}
    for ln in (v or {}).get("lines", []):
        if ln.get("ident") or ln.get("how") == "skip" or not ln.get("opts"):
            continue
        c = ln["opts"][0]
        out[c] = out.get(c, 0) + int(round(ln.get("qty") or 1))
    return [[c, q] for c, q in out.items()]


async def stores_of(gid: str, cache: dict) -> dict | None:
    if gid not in cache:
        try:
            cache[gid] = json.loads((await cefo_answer("stores", gid, 0)).body)
        except HTTPException:
            cache[gid] = None
    return cache[gid]


def ident_of(stores: dict, vk: str, coy: str | None) -> list[str]:
    """The identifiers set for a stores column (Setup), for that company on the A/B Coy tab."""
    v = next((v for n, v in enumerate(stores["vehicles"]) if f"{n}|{v['unit']} / {v['role']}" == vk), None)
    if not v:
        return []
    night = night_setting(stores["tab"]["gid"], night_coys(stores["tab"]["name"]), coy)
    picks = (night.get("veh") or {}).get(vk, {}).get("picks", {})
    seen: dict = {}
    out = []
    for ln in v["lines"]:
        k = " ".join(ln["text"].lower().split())
        seen[k] = seen.get(k, 0) + 1
        key = k if seen[k] == 1 else f"{k}#{seen[k]}"
        if ln.get("ident") and picks.get(key):
            out.append(picks[key])
    return out


async def presets_rlc(only: str = "", coy: str = "") -> dict:
    """The presets as one RLC string, each with its vehicle's identifier; a preset of the A/B Coy stores once for each
    company ('A/B' in its name becomes A or B)."""
    lst, _ = await preset_list()
    cache: dict = {}
    out, n = ["RLC-presets"], 0
    for p in lst:
        if only and p["id"] != only:
            continue
        variants = [(p["name"], None)]
        stores = None
        items0 = p["items"]
        if p.get("col"):
            gid, vk = p["col"].split("|", 1)
            stores = await stores_of(gid, cache)
            if stores and p.get("sheet"):
                # this preset follows the stores sheet (the master): its column as the sheet has it now
                items0 = sheet_items(stores, vk)
            if stores and (stores.get("night") or {}).get("coys"):
                cs = [coy] if coy in stores["night"]["coys"] else stores["night"]["coys"]
                variants = [(re.sub(r"\bA\s*/\s*B\b", c, p["name"]) if re.search(r"\bA\s*/\s*B\b", p["name"]) else f"{p['name']} {c} Coy", c) for c in cs]
        for name, c in variants:
            items = [list(x) for x in items0]
            if stores:
                have = {x[0].lower() for x in items}
                items += [[i, 1] for i in ident_of(stores, vk, c) if i.lower() not in have]
            out.append("^" + re.sub(r"[!^]", "", name))
            for cls, q in items:
                if q > 0 and not re.search(r"[!^]", cls):
                    out += [cls, str(int(q))]
            n += 1
    return {"text": "!".join(out), "count": n}


async def spawn_answer(pick: dict, vehicles: list[dict], fresh: bool = False) -> dict:
    """Per stores column the position of the vehicle list it is (set in Setup as stspawn|<gid>|<vk>, '' = none; else matched
    by name), and per company the vehicle of that position with the class each mission's spawner has."""
    sp = cefo_mod.spawn_families()
    rows, source = await vehicle_rows(30 if fresh else CACHE_SECONDS)
    for r in rows:
        # a row edited in the cockpit names its vehicle family; one from the document has vehicle and type to resolve
        r["fam"] = r.get("fam") or cefo_mod.resolve_family(r.get("vehicle", ""), r.get("type", ""), sp["fams"])
        f = sp["fams"].get(r["fam"]) if r["fam"] else None
        r["missions"] = {m: (f["missions"].get(m) if f else None) for m in sp["missions"]}
        r["classes"] = f["classes"] if f else []
    positions = list(dict.fromkeys(r["pos"] for r in rows))
    coys = coys_of_tab(pick["name"])
    veh = {}
    for n, v in enumerate(vehicles):
        vk = f"{n}|{v['unit']} / {v['role']}"
        got = latest_setting(f"stspawn|{pick['gid']}|{vk}")
        pos = got if isinstance(got, str) else cefo_mod.match_position(f"{v['unit']} {v['role']}", positions)
        veh[vk] = {"pos": pos or None, "set": isinstance(got, str),
                   "by": [r for r in rows if pos and r["pos"] == pos and (coys is None or r["coy"] in coys)]}
    return {"missions": sp["missions"], "doc": f"https://docs.google.com/document/d/{VEHICLE_DOC}/edit", "rows": rows, "source": source,
            "positions": positions, "coys": coys, "veh": veh}


async def helmet_owners(helmets: list[dict]) -> dict:
    """Whose personal 4IB helmet is whose: set in Setup (helmetowner|<class>, '' = nobody), else by the name on the helmet
    ('4IB Griff', '4IB L. Smith') when exactly one person of the ORBAT has that surname (and initial)."""
    try:
        names = sorted({p["name"] for p in await people() if p.get("name")})
    except HTTPException:
        names = []
    with db() as con:
        rows = con.execute("select key, payload from entries where type='setting' and key like 'helmetowner|%' order by id").fetchall()
    set_ = {k.split("|", 1)[1]: json.loads(v) for k, v in rows}
    out = {}
    for h in helmets:
        c = h["c"].lower()
        if c in set_ and set_[c] is not None:
            out[h["c"]] = {"owner": set_[c] or None, "set": True}
            continue
        m = re.match(r"^4IB\s+(?:([A-Z])\.\s*)?([A-Za-z'-]+)$", h["n"].strip())
        if not m:
            continue
        ini, sur = m.group(1), m.group(2).lower()
        hits = [n for n in names if n.split()[-1].lower() == sur and (not ini or n.upper().startswith(ini + "."))]
        if len(hits) == 1:
            out[h["c"]] = {"owner": hits[0]}
    return out


# ---------- arsenal matching: lines the matcher is unsure about, fixed for everyone ----------
def is_hq(roles: list[dict]) -> bool:
    return any(r["scope"] == "all" for r in roles)


def latest_setting(key: str):
    with db() as con:
        row = con.execute("select payload from entries where type='setting' and key=? order by id desc limit 1", (key,)).fetchone()
    return json.loads(row[0]) if row else None


def fix_access() -> list[str]:
    """Forum ids of the members JAC HQ gave access to the arsenal matching (JAC HQ always has it)."""
    v = latest_setting("cefoaccess")
    return [str(x) for x in v] if isinstance(v, list) else []


def is_sqn_hq(roles: list[dict]) -> bool:
    """Squadron HQ and above: JAC HQ (all) or a squadron lead (sq:...)."""
    return any(r["scope"] == "all" or r["scope"].startswith("sq:") for r in roles)


def is_jac_hq(me: dict | None) -> bool:
    return bool(me) and any(r["scope"] == "all" for r in me.get("roles", []))


def can_vehlist(me: dict | None) -> bool:
    """The vehicle list: No. 18 Squadron HQ and JAC HQ."""
    return bool(me) and any(r["scope"] in ("all", "sq:No. 18") for r in me.get("roles", []))


def can_fix(me: dict | None) -> bool:
    """Arsenal matching and the stores of a night: Squadron HQs and JAC HQ only (the player's own 'or' choices are not edits)."""
    return bool(me) and is_sqn_hq(me.get("roles", []))


def fix_key(text: str) -> str:
    return "cefofix|" + hashlib.sha1(" ".join(text.lower().split()).encode()).hexdigest()[:16]


def all_fixes() -> dict[str, dict]:
    with db() as con:
        rows = con.execute("select key, payload, ts, author_uid from entries where type='setting' and key like 'cefofix|%' order by id").fetchall()
    out = {}
    for k, pl, ts, au in rows:
        v = json.loads(pl)
        if isinstance(v, dict) and (v.get("opts") or v.get("skip")):
            out[k] = {**v, "ts": ts, "by": au}
        else:
            out.pop(k, None)
    return out


def apply_fixes(out: dict, fixes: dict) -> dict:
    """A fixed line takes the classes set in Setup; a fix to 'not an inventory item' leaves it out of scripts."""
    if not fixes:
        return out
    cat = cefo_mod.catalog()["by"]
    items = dict(out.get("items", {}))
    wanted = {c.lower() for c in items} | {c.lower() for f in fixes.values() for c in f.get("opts", [])}
    def fix_lines(lines):
        res = []
        for ln in lines:
            f = fixes.get(fix_key(ln["text"]))
            if f:
                ln = {**ln, "how": "skip" if f.get("skip") else "fixed", "opts": [] if f.get("skip") else [c for c in f["opts"]], "fixed": True}
                for c in ln["opts"]:
                    e = cat.get(c.lower())
                    if e and c not in items:
                        items[c] = cefo_mod.item_view(e, wanted)
            res.append(ln)
        return res
    key = "roles" if "roles" in out else "vehicles"
    return {**out, key: [{**r, "lines": fix_lines(r["lines"])} for r in out.get(key, [])], "items": items}


CHOICE = re.compile(r"^\s*choose\s*:|\s+or\s+|(?<!\bw)\s*/\s*", re.I)


def UNSURE(ln: dict) -> bool:
    """A best-guess rule, a class missing from the arsenal, a match by similar words, or one name with several classes.
    'Choose: A or B' lines are a choice for the player, not a doubt."""
    if ln.get("unsure") or ln.get("missing") or ln.get("how") in ("guess", "none"):
        return True
    return ln.get("how") == "name" and len(ln.get("opts", [])) > 1 and not CHOICE.search(ln["text"])


def IS_CHOICE(ln: dict) -> bool:
    """A 'Choose: A or B' line with more than one class: the player picks, unless it is set for everyone in Setup."""
    # a personal helmet line has its own step on the CEFO page (owners in Setup, Personal helmets): nothing to decide here
    return len(ln.get("opts", [])) > 1 and bool(CHOICE.search(ln["text"])) and not UNSURE(ln) and not ln.get("personal")


_review: dict = {"at": 0, "list": None}


@app.get("/api/arsenal/review")
async def arsenal_review(request: Request):
    """Every line of every CEFO and Stores tab the matcher was unsure about, plus the ones already fixed."""
    me = await require_member(request)
    if not can_fix(me):
        raise HTTPException(403, "You do not have access to the arsenal matching")
    out = await review_lines()
    _review.update(at=time.time(), list=out)
    return out


@app.get("/api/arsenal/pending")
async def arsenal_pending(request: Request):
    """For the Needs you list of those who fix lines: the open ones (not the player's choices), read at most every 10 minutes."""
    me = await require_member(request)
    if not can_fix(me):
        return {"open": []}
    if _review["list"] is None or time.time() - _review["at"] > 600:
        _review.update(at=time.time(), list=await review_lines())
    return {"open": [{"key": x["key"], "text": x["text"], "where": x["where"][:3]} for x in _review["list"] if not x["fix"] and not x["choice"]]}


async def review_lines() -> list:
    fixes, seen = all_fixes(), {}
    cat = cefo_mod.catalog()["by"]
    for kind in ("cefo", "stores"):
        _, _, tabs = await cefo_source(kind, "")
        for t in tabs:
            try:
                key, pick, _ = await cefo_source(kind, t["gid"])
                raw = json.loads((await cefo_answer(kind, t["gid"], 0, fixed=False)).body)
            except HTTPException:
                continue
            for r in raw.get("roles", raw.get("vehicles", [])):
                for ln in r["lines"]:
                    k = fix_key(ln["text"])
                    if ln.get("ident") or not (UNSURE(ln) or IS_CHOICE(ln) or k in fixes):
                        continue
                    x = seen.setdefault(k, {"key": k, "text": ln["text"], "how": ln.get("how"), "note": ln.get("note"), "opts": [], "where": [], "fix": fixes.get(k),
                                            "choice": IS_CHOICE(ln), "kinds": []})
                    if kind not in x["kinds"]:
                        x["kinds"].append(kind)
                    for c in ln.get("opts", []) + ln.get("alts", []):
                        if c not in [o["c"] for o in x["opts"]]:
                            e = raw["items"].get(c) or cat.get(c.lower()) or {}
                            x["opts"].append({"c": c, "n": e.get("n", c)})
                    w = f"{t['name']}: {r['unit']} / {r['role']}"
                    if w not in x["where"]:
                        x["where"].append(w)
    for f in (x["fix"] for x in seen.values() if x["fix"]):
        f["names"] = {c: (cat.get(c.lower()) or {}).get("n", c) for c in f.get("opts", [])}
    order = {"none": 0, "guess": 1, "name": 2}
    return sorted(seen.values(), key=lambda x: (bool(x["fix"]), x["choice"], order.get(x["how"], 3), x["text"].lower()))


@app.get("/api/cefo/mine")
async def cefo_mine(request: Request):
    """The signed-in member's own CEFO loadouts (picks, extras and what the CEFO said when they saved)."""
    me = await require_member(request)
    with db() as con:
        row = con.execute("select payload, ts from entries where type='cefomine' and key=? order by id desc limit 1", (str(me["forum_uid"]),)).fetchone()
    return {"mine": json.loads(row[0]), "ts": row[1]} if row else {"mine": None}


@app.put("/api/cefo/mine")
async def cefo_mine_save(request: Request):
    me = await require_member(request)
    body = await request.json()
    text = json.dumps(body.get("mine"))
    if not isinstance(body.get("mine"), dict) or len(text) > 60000:
        raise HTTPException(400, "Not a loadout")
    ts = datetime.now(timezone.utc).isoformat()
    with db() as con:
        # only the latest is kept
        con.execute("delete from entries where type='cefomine' and key=?", (str(me["forum_uid"]),))
        con.execute("insert into entries(ts, type, key, payload, author_uid) values(?,?,?,?,?)", (ts, "cefomine", str(me["forum_uid"]), text, me["forum_uid"]))
    return {"ts": ts}


@app.get("/api/arsenal/access")
async def arsenal_access(request: Request):
    me = await require_member(request)
    return {"uids": fix_access(), "can_fix": can_fix(me), "can_grant": is_hq(me["roles"])}


@app.on_event("startup")
async def warm_cefo():
    """Read the arsenal catalog and the default CEFO and Stores tabs right after a restart, so the first visitor does not wait."""
    async def go():
        try:
            await asyncio.to_thread(cefo_mod.catalog)
            await cefo()
            await stores()
        except Exception:  # noqa: BLE001 - warming is best effort
            pass
    asyncio.create_task(go())


@app.get("/api/cefo")
async def cefo(tab: str = "", fresh: int = 0):
    return await cefo_answer("cefo", tab, fresh)


@app.get("/api/vehicles")
async def vehicles(request: Request):
    """The vehicle list for Admin: its rows (resolved), every vehicle family with what each mission's spawner has."""
    me = await current(request)
    if not me:
        raise HTTPException(401)
    sp = cefo_mod.spawn_families()
    ans = await spawn_answer({"name": "", "gid": ""}, [])
    fams = {f: {"missions": {m: x["c"] for m, x in v["missions"].items()}, "classes": v["classes"]} for f, v in sp["fams"].items()
            if v["missions"] or any(c.lower().startswith("4ib_") for c in v["classes"])}
    return JSONResponse({**{k: ans[k] for k in ("missions", "doc", "rows", "source")}, "fams": fams, "can_edit": can_vehlist(me)},
                        headers={"Cache-Control": "no-store"})


@app.get("/api/presets")
async def presets(request: Request):
    me = await current(request)
    if not me:
        raise HTTPException(401)
    lst, source = await preset_list()
    with db() as con:
        rows = con.execute("select key, payload, ts, author_uid from entries where type='setting' and key like 'presetreq|%' order by id").fetchall()
    reqs = {}
    for k, v, ts, uid in rows:
        reqs[k.split("|", 1)[1]] = {**(json.loads(v) or {}), "ts": ts, "uid": uid} if json.loads(v) else None
    reqs = {k: v for k, v in reqs.items() if v}
    cache: dict = {}
    sheet = {}
    for p in lst:
        if p.get("col"):
            st = await stores_of(p["col"].split("|", 1)[0], cache)
            if st:
                sheet[p["id"]] = sheet_items(st, p["col"].split("|", 1)[1])
    cat = cefo_mod.catalog()["by"]
    classes = ({c for p in lst for c, _ in p["items"]} | {c for r in reqs.values() for c, _ in r.get("items", [])}
               | {c for x in sheet.values() for c, _ in x})
    # items typed in by hand (label and class name, not in the arsenal list) keep the label they were given
    labels = {**{c: n for r in reqs.values() for c, n in (r.get("labels") or {}).items()}, **((latest_setting("presets") or {}).get("labels") or {})}
    names = {c: (cat.get(c.lower()) or {}).get("n") or labels.get(c) for c in classes}
    return JSONResponse({"list": lst, "sheet": sheet, "source": source, "doc": f"https://docs.google.com/document/d/{PRESETS_DOC}/edit", "requests": reqs,
                         "names": names, "labels": labels, "can_edit": is_jac_hq(me), "can_request": can_vehlist(me)}, headers={"Cache-Control": "no-store"})


@app.get("/api/presets/rlc")
async def presets_rlc_get(request: Request, id: str = "", coy: str = ""):
    if not await current(request):
        raise HTTPException(401)
    return JSONResponse(await presets_rlc(id, coy), headers={"Cache-Control": "no-store"})


@app.get("/api/stores")
async def stores(tab: str = "", fresh: int = 0, night: str = ""):
    return await cefo_answer("stores", tab, fresh, night=night)


@app.get("/api/arsenal/search")
async def arsenal_search(slot: str = "", q: str = ""):
    if len(q.strip()) < 2:
        return []
    return cefo_mod.search(slot, q[:60])


@app.get("/api/arsenal/names")
async def arsenal_names(c: str = ""):
    """Display name and slot of up to 200 classes (comma separated), for the CEFO sheet's Apps Script (sheet/CEFO.gs). Public."""
    by = cefo_mod.catalog()["by"]
    out = {}
    for k in [x.strip() for x in c.split(",") if x.strip()][:200]:
        e = by.get(k.lower())
        if e:
            out[k] = {"n": e["n"], "s": e["s"]}
    return out


@app.get("/copy.html")
async def copy_page():
    """Static copy page of the CEFO sheet (sheet/CEFO.gs). Public, also works from GitHub Pages."""
    return FileResponse(ROOT / "copy.html", headers={"Cache-Control": "no-cache"})


@app.get("/")
async def index():
    return FileResponse(ROOT / "index.html", headers={"Cache-Control": "no-cache"})
