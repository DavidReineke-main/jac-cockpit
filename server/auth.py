"""The signed-in person: Google account in the session, linked forum user id, ORBAT rows, roles and rules."""
from __future__ import annotations

from fastapi import HTTPException, Request

from . import sheets
from .access import acting_roles, roles_for
from .policy import effective_policy, empty_policy


async def current(request: Request) -> dict | None:
    s = request.session
    if not s.get("google_sub"):
        return None
    me = {"email": s.get("email"), "name": s.get("gname"), "forum_uid": s.get("forum_uid"), "forum_display": s.get("forum_display")}
    if me["forum_uid"]:
        rows = [p for p in await sheets.people() if p["uid"] == me["forum_uid"]]
        me["orbat"] = rows
        me["roles"] = roles_for(rows)
        me["member"] = bool(rows)
        me["policy"] = effective_policy(rows, me["roles"])
        me["roles"] += acting_roles(rows)
    else:
        me["roles"], me["member"], me["policy"] = [], False, empty_policy()
    return me


async def require_member(request: Request) -> dict:
    me = await current(request)
    if not me or not me["member"]:
        raise HTTPException(401, "Sign in with Google and the forum first")
    return me


async def require_signed_in(request: Request) -> dict:
    me = await current(request)
    if not me:
        raise HTTPException(401)
    return me


def deny_if_ruled_out(me: dict, action: str, msg: str = "Your rules do not allow this") -> None:
    """A superior's rules can take an action away (policy deny)."""
    if action in me["policy"]["deny"]:
        raise HTTPException(403, msg)
