"""Advertising: the schedule for the advertising team, and what its members save. Every write answers with the new state."""
from __future__ import annotations

from fastapi import APIRouter, HTTPException, Request

from .. import adverts, db, sheets
from ..auth import require_member

router = APIRouter()


async def _team_member(request: Request, *roles: str) -> dict:
    me = await require_member(request)
    if adverts.role_of(me) not in roles:
        raise HTTPException(403, "Your role in the advertising team does not allow this")
    return me


async def _body(request: Request) -> dict:
    try:
        body = await request.json()
    except ValueError:
        body = None
    if not isinstance(body, dict):
        raise HTTPException(400, "Expected an object")
    return body


async def _state(me: dict) -> dict:
    return adverts.state(me, await sheets.people())


@router.get("/api/adverts")
async def get_adverts(request: Request):
    return await _state(await require_member(request))


@router.put("/api/adverts/{part}")
async def save_part(part: str, request: Request):
    me = await _team_member(request, "lead")
    rows = (await _body(request)).get("rows")
    if part == "channels":
        rows = adverts.clean_channels(rows)
    elif part == "texts":
        rows = adverts.clean_texts(rows)
    elif part == "team":
        rows = adverts.clean_team(rows, await sheets.people())
    else:
        raise HTTPException(404)
    db.add_entry("advert", part, rows, me["forum_uid"])
    return await _state(me)


@router.put("/api/adverts/plan/{ch}/{n}")
async def save_plan(ch: str, n: int, request: Request):
    me = await _team_member(request, "lead")
    if not 0 <= n < 100000 or not any(c["id"] == ch for c in db.latest("advert", "channels") or []):
        raise HTTPException(404, "No such channel")
    db.add_entry("advert", f"plan|{ch}|{n}", adverts.clean_plan(await _body(request)), me["forum_uid"])
    return await _state(me)


@router.post("/api/adverts/posts")
async def add_post(request: Request):
    me = await _team_member(request, "lead", "post")
    adverts.log_post(me, await _body(request))
    return await _state(me)


@router.delete("/api/adverts/posts/{pid}")
async def undo_post(pid: str, request: Request):
    me = await _team_member(request, "lead", "post")
    p = db.latest("adpost", pid)
    if not p:
        raise HTTPException(404, "No such post")
    if p["by"] != me["forum_uid"] and adverts.role_of(me) != "lead":
        raise HTTPException(403, "Only a lead takes back somebody else's post")
    db.add_entry("adpost", pid, None, me["forum_uid"])
    return await _state(me)
