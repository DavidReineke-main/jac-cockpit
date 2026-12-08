"""CEFO and Stores pages (public), the arsenal matching in Setup, vehicles and RLC presets."""
from __future__ import annotations

import json

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse

from .. import access, cefo as matcher, db, loadouts
from ..auth import require_member, require_signed_in
from ..presets import presets_rlc, presets_view
from ..vehicles import spawn_answer, vehicle_families

router = APIRouter()
NO_STORE = {"Cache-Control": "no-store"}
MAX_LOADOUT = 60000


def fresh_json(data) -> JSONResponse:
    return JSONResponse(data, headers=NO_STORE)


@router.get("/api/cefo")
async def cefo(tab: str = "", fresh: int = 0):
    return fresh_json(await loadouts.loadout("cefo", tab, bool(fresh)))


@router.get("/api/stores")
async def stores(tab: str = "", fresh: int = 0, night: str = ""):
    return fresh_json(await loadouts.loadout("stores", tab, bool(fresh), night=night))


@router.get("/api/arsenal/search")
async def arsenal_search(slot: str = "", q: str = ""):
    if len(q.strip()) < 2:
        return []
    return matcher.search(slot, q[:60])


@router.get("/api/arsenal/review")
async def arsenal_review(request: Request):
    """Every line of every CEFO and Stores tab the matcher was unsure about, plus the ones already fixed."""
    me = await require_member(request)
    if not access.can_fix(me):
        raise HTTPException(403, "You do not have access to the arsenal matching")
    return await loadouts.review_lines()


@router.get("/api/arsenal/pending")
async def arsenal_pending(request: Request):
    """For the Needs you list of those who fix lines."""
    me = await require_member(request)
    if not access.can_fix(me):
        return {"open": []}
    return {"open": await loadouts.pending_lines()}


@router.get("/api/arsenal/access")
async def arsenal_access(request: Request):
    me = await require_member(request)
    v = db.latest_setting("cefoaccess")
    return {"uids": [str(x) for x in v] if isinstance(v, list) else [], "can_fix": access.can_fix(me), "can_grant": access.is_hq(me["roles"])}


# ---------- the member's own CEFO loadouts ----------
@router.get("/api/cefo/mine")
async def cefo_mine(request: Request):
    """The signed-in member's own CEFO loadouts (picks, extras and what the CEFO said when they saved)."""
    me = await require_member(request)
    row = db.latest_row("cefomine", str(me["forum_uid"]))
    return {"mine": row[0], "ts": row[1]} if row else {"mine": None}


@router.put("/api/cefo/mine")
async def cefo_mine_save(request: Request):
    me = await require_member(request)
    body = await request.json()
    text = json.dumps(body.get("mine"))
    if not isinstance(body.get("mine"), dict) or len(text) > MAX_LOADOUT:
        raise HTTPException(400, "Not a loadout")
    uid = str(me["forum_uid"])
    db.delete_entries("cefomine", uid)  # only the latest is kept
    return {"ts": db.add_entry("cefomine", uid, None, me["forum_uid"], text=text)}


# ---------- vehicles and presets ----------
@router.get("/api/vehicles")
async def vehicles(request: Request):
    """The vehicle list: its rows (resolved), every vehicle family with what each mission's spawner has."""
    me = await require_signed_in(request)
    ans = await spawn_answer({"name": "", "gid": ""}, [])
    return fresh_json({**{k: ans[k] for k in ("missions", "doc", "rows", "source")}, "fams": vehicle_families(), "can_edit": access.can_vehlist(me)})


@router.get("/api/presets")
async def presets(request: Request):
    me = await require_signed_in(request)
    return fresh_json(await presets_view(access.is_jac_hq(me), access.can_vehlist(me)))


@router.get("/api/presets/rlc")
async def presets_rlc_get(request: Request, id: str = "", coy: str = ""):
    await require_signed_in(request)
    return fresh_json(await presets_rlc(id, coy))
