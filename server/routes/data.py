"""Sheets for members and the entries everyone shares (staffing, checklists, settings, cycle, access, rules)."""
from __future__ import annotations

import json
from typing import Any, Awaitable, Callable

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import PlainTextResponse

from .. import access, config, db, loadouts, sheets
from ..auth import deny_if_ruled_out, require_member
from ..policy import can_set_policy, clean_policy
from ..presets import find_preset
from ..sheets import request_age, sheet_csv

router = APIRouter()
ENTRY_TYPES = {"staffing", "check", "setting", "cycle", "roles", "policy", "assign"}
HIDDEN_TYPES = ("cefomine", "advert", "adpost")  # served by /api/cefo/mine (personal) and /api/adverts (its team) only
MAX_ENTRY = 20000


@router.get("/api/sheet/{name}")
async def sheet(name: str, request: Request, fresh: int = 0):
    if name not in config.SHEETS:
        raise HTTPException(404)
    if name not in config.PUBLIC_SHEETS:
        await require_member(request)
    return PlainTextResponse(await sheet_csv(name, request_age(name, bool(fresh))), media_type="text/csv", headers={"Cache-Control": "no-store"})


@router.get("/api/sheet/{name}/marks")
async def sheet_marks(name: str, request: Request, fresh: int = 0):
    if name not in config.SHEET_MARKS:
        raise HTTPException(404)
    await require_member(request)
    tab, label = config.SHEET_MARKS[name]
    return await sheets.sheet_marks(name, tab, label, request_age(name, bool(fresh)))


@router.get("/api/entries")
async def entries(request: Request):
    await require_member(request)
    return db.all_entries(exclude=HIDDEN_TYPES)


# ---------- who may save which setting ----------
# Settings outside the posts' own scopes, checked in this order; the first that matches decides.
# Each: (exact key or key prefix ending in '|', check(me, key, payload) -> error or None)
Check = Callable[[dict, str, Any], Awaitable[str | None]]


def _need(pred: Callable[[dict], bool], msg: str) -> Check:
    async def check(me, key, payload):
        return None if pred(me) else msg
    return check


async def _vehlist(me, key, payload):
    if not access.can_vehlist(me):
        return "Only No. 18 Squadron HQ and JAC HQ edit the vehicle list"
    rows = payload.get("rows") if isinstance(payload, dict) else None
    if not isinstance(rows, list) or not all(isinstance(r, dict) and isinstance(r.get("pos", ""), str) for r in rows):
        raise HTTPException(400, "The vehicle list needs rows")


async def _presets(me, key, payload):
    if not access.is_jac_hq(me):
        return "Only JAC HQ edits the RLC presets"
    if not isinstance(payload, dict) or not isinstance(payload.get("list"), list):
        raise HTTPException(400, "The presets need a list")


async def _preset_request(me, key, payload):
    # a change request for a preset No. 18 Squadron HQ may ask for (the Chinook); JAC HQ approves or rejects it
    target = await find_preset(key.split("|", 1)[1])
    if not target:
        raise HTTPException(404, "No such preset")
    if not (access.is_jac_hq(me) or (access.can_vehlist(me) and target.get("req18"))):
        return "Only No. 18 Squadron HQ asks for changes to this preset"


NO_FIX = "You do not have access to the arsenal matching"
SETTING_RULES: list[tuple[str, Check]] = [
    ("vehlist", _vehlist),
    ("esc|", _need(access.in_command, "Only those in command note reminders")),  # reminders for overdue admin tasks
    ("reminders", _need(access.is_jac_hq, "Only JAC HQ sets the reminders")),
    ("presets", _presets),
    ("presetreq|", _preset_request),
    ("helmetowner|", _need(access.can_fix, "Only the Squadron HQs and JAC HQ set helmets and uniforms")),
    ("allowedwear|", _need(access.can_fix, "Only the Squadron HQs and JAC HQ set helmets and uniforms")),
    ("stnight|", _need(access.can_fix, "Only the Squadron HQs and JAC HQ set the stores")),  # a night's stores
    ("stspawn|", _need(access.can_fix, "Only the Squadron HQs and JAC HQ set the stores")),
    ("crreq|", _need(access.can_fix, "Only the Squadron HQs and JAC HQ set the stores")),
    ("cefoaccess", _need(lambda me: access.is_hq(me["roles"]), NO_FIX)),
    ("cefofix|", _need(access.can_fix, NO_FIX)),
]


def _rule_for(key: str) -> Check | None:
    return next((check for k, check in SETTING_RULES if (key.startswith(k) if k.endswith("|") else key == k)), None)


async def check_entry(me: dict, etype: str, key: str, payload: Any) -> None:
    """Raises unless the signed-in member may save this entry."""
    rule = _rule_for(key) if etype == "setting" else None
    if rule:
        err = await rule(me, key, payload)
    elif etype == "policy":
        err = None if can_set_policy(me["roles"], key) else "Your post does not allow this change"
    else:
        err = None if access.can_edit(me["roles"], etype, key) else "Your post does not allow this change"
    if err:
        raise HTTPException(403, err)
    deny_if_ruled_out(me, etype, "Your rules do not allow this change")


def report_override(me: dict, key: str, payload: dict) -> dict:
    """A night's report override (reportOvr: the report counted as done without the forum) is No. 18 HQ's and JAC HQ's.
    Anyone else saving the night's checks keeps the override as it is; a changed override gets the forum id of who set it."""
    prev = db.latest("check", key)
    old = (prev if isinstance(prev, dict) else {}).get("reportOvr") or {}
    new = payload.get("reportOvr") or {}
    if new == old:
        return payload
    scopes = access.scopes_of(me["roles"])
    if not ({"all", "sq:No. 18"} & scopes):
        return {**payload, "reportOvr": old} if old else {k: v for k, v in payload.items() if k != "reportOvr"}
    if not isinstance(new, dict):
        raise HTTPException(400, "reportOvr must be an object")
    stamped = {}
    for unit, v in new.items():
        if not isinstance(v, dict):
            raise HTTPException(400, "reportOvr entries must be objects")
        stamped[unit] = {**v, "uid": me["forum_uid"]} if v != old.get(unit) else v
    return {**payload, "reportOvr": stamped}


@router.post("/api/entries")
async def add_entry(request: Request):
    me = await require_member(request)
    body = await request.json()
    etype, key, payload = body.get("type"), str(body.get("key", ""))[:100], body.get("payload")
    if etype not in ENTRY_TYPES or not key:
        raise HTTPException(400, "Unknown entry")
    await check_entry(me, etype, key, payload)
    if etype == "policy":
        payload = clean_policy(payload)
    if etype == "check" and isinstance(payload, dict):
        payload = report_override(me, key, payload)
    if etype == "staffing":
        bad = access.staffing_problems(key, payload, await sheets.people())
        if bad:
            raise HTTPException(422, "; ".join(bad[:3]))
    if etype == "setting" and key.startswith("cefofix|"):
        loadouts.forget_review()
    text = json.dumps(payload)
    if len(text) > MAX_ENTRY:
        raise HTTPException(413, "Entry too large")
    return {"ts": db.add_entry(etype, key, payload, me["forum_uid"], text=text)}
