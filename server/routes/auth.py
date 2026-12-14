"""Sign-in: Google first, then once a link to the forum profile through a one-time code in the forum signature."""
from __future__ import annotations

import time

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token

from .. import config, db, sheets
from ..auth import current, require_member
from ..forum import new_code, profile_contains

router = APIRouter()
LINK_KEYS = ("link_uid", "link_code", "link_exp")
SIGNIN_KEYS = ("signin_uid", "signin_code", "signin_exp")


@router.get("/api/config")
async def client_config():
    return {"google_client_id": config.GOOGLE_CLIENT_ID}


@router.post("/auth/google")
async def auth_google(request: Request):
    body = await request.json()
    try:
        info = id_token.verify_oauth2_token(body.get("credential", ""), google_requests.Request(), config.GOOGLE_CLIENT_ID)
    except ValueError:
        raise HTTPException(401, "Google sign-in could not be verified")
    request.session.update({"google_sub": info["sub"], "email": info.get("email"), "gname": info.get("name")})
    link = db.forum_link(info["sub"])
    if link:
        request.session.update({"forum_uid": link[0], "forum_display": link[1]})
    return await current(request)


@router.post("/auth/forum/start")
async def forum_start(request: Request):
    """Step 1 of linking: the member says which forum profile is theirs and gets a one-time code."""
    if not request.session.get("google_sub"):
        raise HTTPException(401, "Sign in with Google first")
    uid = str((await request.json()).get("uid", ""))
    if not uid.isdigit() or not any(p["uid"] == uid for p in await sheets.people()):
        raise HTTPException(400, "Pick yourself from the JAC ORBAT")
    code = new_code()
    request.session.update({"link_uid": uid, "link_code": code, "link_exp": time.time() + 3600})
    return {"code": code, "uid": uid, "editsig": "https://4thib.co.uk/usercp.php?action=editsig"}


@router.post("/auth/forum/check")
async def forum_check(request: Request):
    """Step 2: the code must now be in that member's public forum signature."""
    s = request.session
    if not s.get("google_sub") or not s.get("link_code") or time.time() > s.get("link_exp", 0):
        raise HTTPException(400, "Start again: the code has expired")
    found, display = await profile_contains(s["link_uid"], s["link_code"])
    if not found:
        raise HTTPException(404, "The code is not in your forum signature yet. Save the signature, then check again")
    db.save_forum_link(s["google_sub"], s.get("email"), s["link_uid"], display)
    s.update({"forum_uid": s["link_uid"], "forum_display": display})
    for k in LINK_KEYS:
        s.pop(k, None)
    return await current(request)


@router.post("/auth/forum/signin/start")
async def forum_signin_start(request: Request):
    """Sign in with the forum alone (the desktop app): the same proof as linking, a one-time code in the forum
    signature of that profile, but no Google account first. The app puts the code in and takes it out again."""
    uid = str((await request.json()).get("uid", ""))
    if not uid.isdigit() or not any(p["uid"] == uid for p in await sheets.people()):
        raise HTTPException(400, "This forum profile is not in the JAC ORBAT")
    code = new_code()
    request.session.update({"signin_uid": uid, "signin_code": code, "signin_exp": time.time() + 600})
    return {"code": code, "uid": uid}


@router.post("/auth/forum/signin/check")
async def forum_signin_check(request: Request):
    s = request.session
    if not s.get("signin_code") or time.time() > s.get("signin_exp", 0):
        raise HTTPException(400, "Start again: the code has expired")
    found, display = await profile_contains(s["signin_uid"], s["signin_code"])
    if not found:
        raise HTTPException(404, "The code is not in the forum signature")
    uid = s["signin_uid"]
    for k in SIGNIN_KEYS:
        s.pop(k, None)
    s.update({"google_sub": "forum:" + uid, "email": None, "gname": display, "forum_uid": uid, "forum_display": display})
    return await current(request)


if config.DEV_LOGIN:
    @router.get("/auth/dev")
    async def dev_login(request: Request, uid: str):
        """Local testing only: act as the forum user `uid`. Never set DEV_LOGIN on the server."""
        request.session.update({"google_sub": "dev-" + uid, "email": "dev@localhost", "gname": "Dev", "forum_uid": uid, "forum_display": ""})
        return await current(request)


@router.get("/api/forum/status")
async def forum_status(request: Request):
    """The forum parts (attendance tracker, LOAs, patrol reports) need a read-only forum account on the server."""
    await require_member(request)
    return {"configured": config.FORUM_ACCOUNT}


@router.post("/auth/logout")
async def logout(request: Request):
    request.session.clear()
    return {"ok": True}


@router.get("/api/me")
async def me(request: Request):
    return await current(request) or JSONResponse({"signed_in": False}, status_code=401)
