"""Advertising: where the recruiting adverts are posted, how often each place allows it, and what is due when.

Only the advertising team sees any of it (entry `advert|team`, kept by its leads), whatever their post in the ORBAT:
lead   everything: channels, adverts, schedule, team
post   logs posts and gets the reminders
view   reads

Entries of type `advert`: `team`, `channels`, `texts`, and `plan|<channel>|<n>` for the n-th post of a channel
(0 = its first) when it is moved, gets another advert or another person. Entries of type `adpost`: one per post, null once undone.
A channel's rhythm says when we want to post (every n days, or on weekdays), its limit what the place allows
(n posts in d days, rolling). The limit wins.
"""
from __future__ import annotations

import re
from datetime import date, datetime, timedelta, timezone

from fastapi import HTTPException

from . import db
from .access import is_jac_hq

TYPES = ("advert", "adpost")
ROLES = ("lead", "post", "view")
KINDS = ("discord", "reddit", "other")
HORIZON = 28     # days of schedule shown ahead
MAX_SLOTS = 40
MAX_TEXT = 12000


def _utc(v: str) -> datetime:
    d = datetime.fromisoformat(v.replace("Z", "+00:00"))
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def _midnight(d: date) -> datetime:
    return datetime(d.year, d.month, d.day, tzinfo=timezone.utc)


# ---------- the team ----------
def team() -> list[dict]:
    return db.latest("advert", "team") or []


def role_of(me: dict) -> str | None:
    """lead, post, view or None. Until a team is saved, JAC HQ sets it up."""
    t = team()
    if not t:
        return "lead" if is_jac_hq(me) else None
    return next((p["role"] for p in t if p["uid"] == me["forum_uid"]), None)


# ---------- the schedule ----------
def free_at(channel: dict, times: list[datetime]) -> datetime | None:
    """When the channel's limit allows the next post after those at `times` (sorted); None: no limit in the way."""
    lim = channel.get("limit")
    if not lim or len(times) < lim["n"]:
        return None
    return times[-lim["n"]] + timedelta(days=lim["days"])


def _rhythm_date(channel: dict, last: date | None) -> date:
    start = date.fromisoformat(channel["start"])
    days = channel.get("weekdays")
    if days:
        d = max(start, last + timedelta(days=1)) if last else start
        while d.weekday() not in days:
            d += timedelta(days=1)
        return d
    return max(start, last + timedelta(days=channel["every"])) if last else start


def slots(channel: dict, posted: list[datetime], plan: dict, today: date) -> list[dict]:
    """The next posts of a channel: the one due now or next, and those after it within the horizon.
    `posted` are the times of its posts, `plan` the changes per post number."""
    if channel.get("off"):
        return []
    times = sorted(posted)
    out: list[dict] = []
    while len(out) < MAX_SLOTS:
        n = len(times)
        own = plan.get(n) or {}
        day = date.fromisoformat(own["date"]) if own.get("date") else _rhythm_date(channel, times[-1].date() if times else None)
        free = free_at(channel, times)
        if free and free.date() > day:
            day = free.date()
        if out:
            day = max(day, today)
            if day > today + timedelta(days=HORIZON):
                break
        out.append({"n": n, "date": day.isoformat(), "moved": bool(own.get("date")), "ad": own.get("ad") or "", "who": own.get("who") or "",
                    "free": free.isoformat() if free and not out else None})
        times.append(max([_midnight(max(day, today)), *times[-1:]]))  # as if posted that day, for the ones after it
    return out


def posts() -> list[dict]:
    """Every post that still counts, oldest first."""
    return sorted((p for p in db.latest_by_key("adpost").values() if p), key=lambda p: p["at"])


def state(me: dict, people: list[dict], now: datetime | None = None) -> dict:
    """All the page needs, for someone on the team; only {role: None} for anybody else."""
    role = role_of(me)
    if not role:
        return {"role": None}
    today = (now or datetime.now(timezone.utc)).date()
    names = {}
    for p in people:
        if p.get("uid"):
            names.setdefault(p["uid"], f"{p['rank']}. {p['name']}" if p["rank"] else p["name"])
    plans: dict[str, dict[int, dict]] = {}
    for key, v in db.latest_by_key("advert", "plan|").items():
        _, ch, n = key.split("|")
        plans.setdefault(ch, {})[int(n)] = v or {}
    log = posts()
    channels = []
    for c in db.latest("advert", "channels") or []:
        times = [_utc(p["at"]) for p in log if p["ch"] == c["id"]]
        channels.append({**c, "count": len(times), "slots": slots(c, times, plans.get(c["id"], {}), today)})
    return {"role": role, "me": me["forum_uid"], "channels": channels, "texts": db.latest("advert", "texts") or [],
            "team": [{**p, "name": names.get(p["uid"], "Not in the ORBAT any more")} for p in team()],
            "posts": [{**p, "name": names.get(p["by"], "")} for p in log[-200:]]}


# ---------- what is saved ----------
def _bad(msg: str) -> HTTPException:
    return HTTPException(400, msg)


def _str(v, n: int) -> str:
    return str(v or "").strip()[:n]


def _id(v) -> str:
    if not isinstance(v, str) or not re.fullmatch(r"[a-z0-9-]{1,24}", v):
        raise _bad("Bad id")
    return v


def _int(v, lo: int, hi: int, what: str) -> int:
    try:
        n = int(v)
    except (TypeError, ValueError):
        raise _bad(f"{what} needs a number") from None
    if not lo <= n <= hi:
        raise _bad(f"{what}: {lo} to {hi}")
    return n


def clean_date(v) -> str:
    try:
        return date.fromisoformat(str(v)).isoformat()
    except ValueError:
        raise _bad("Not a date") from None


def clean_url(v) -> str:
    u = _str(v, 500)
    if u and not re.match(r"^https?://[^\s\"'<>]+$", u):
        raise _bad("A link starts with https://")
    return u


def _rows(v, n: int) -> list[dict]:
    if not isinstance(v, list) or len(v) > n or not all(isinstance(r, dict) for r in v):
        raise _bad("Expected a list")
    return v


def _unique(rows: list[dict], key: str) -> list[dict]:
    if len({r[key] for r in rows}) != len(rows):
        raise _bad("Twice in the list")
    return rows


def clean_channels(v) -> list[dict]:
    out = []
    for r in _rows(v, 40):
        name = _str(r.get("name"), 60)
        if not name:
            raise _bad("Every channel needs a name")
        c = {"id": _id(r.get("id")), "name": name, "kind": r.get("kind") if r.get("kind") in KINDS else "other", "url": clean_url(r.get("url")),
             "start": clean_date(r.get("start")), "ad": _str(r.get("ad"), 24), "who": _str(r.get("who"), 12), "off": bool(r.get("off")), "limit": None}
        if r.get("limit"):
            if not isinstance(r["limit"], dict):
                raise _bad("Bad limit")
            c["limit"] = {"n": _int(r["limit"].get("n"), 1, 50, "Posts allowed"), "days": _int(r["limit"].get("days"), 1, 365, "Days of the limit")}
        if r.get("weekdays"):
            if not isinstance(r["weekdays"], list):
                raise _bad("Bad weekdays")
            c["weekdays"] = sorted({_int(d, 0, 6, "Weekday") for d in r["weekdays"]})
        else:
            c["every"] = _int(r.get("every"), 1, 365, "Post every … days")
        out.append(c)
    return _unique(out, "id")


def clean_texts(v) -> list[dict]:
    out = [{"id": _id(r.get("id")), "title": _str(r.get("title"), 100) or "Untitled", "text": str(r.get("text") or "")[:MAX_TEXT]} for r in _rows(v, 60)]
    return _unique(out, "id")


def clean_team(v, people: list[dict]) -> list[dict]:
    known = {p["uid"] for p in people if p.get("uid")} | {p["uid"] for p in team()}
    out = []
    for r in _rows(v, 40):
        if r.get("uid") not in known:
            raise _bad("Only people in the JAC ORBAT can be added: they sign in with their forum profile")
        if r.get("role") not in ROLES:
            raise _bad("Unknown role")
        out.append({"uid": r["uid"], "role": r["role"]})
    if not any(r["role"] == "lead" for r in out):
        raise _bad("The team needs at least one lead")
    return _unique(out, "uid")


def clean_plan(v) -> dict:
    if not isinstance(v, dict):
        raise _bad("Expected the changes to one post")
    out = {"ad": _str(v.get("ad"), 24), "who": _str(v.get("who"), 12)}
    if v.get("date"):
        out["date"] = clean_date(v["date"])
    return {k: x for k, x in out.items() if x}


# ---------- logging a post ----------
def log_post(me: dict, body: dict, now: datetime | None = None) -> None:
    """Writes down a post. 409 when somebody logged one meanwhile or the limit does not allow it, unless `force`."""
    now = now or datetime.now(timezone.utc)
    ch = next((c for c in db.latest("advert", "channels") or [] if c["id"] == body.get("ch")), None)
    if not ch:
        raise HTTPException(404, "No such channel")
    try:
        at = _utc(str(body.get("at"))).astimezone(timezone.utc) if body.get("at") else now
    except ValueError:
        raise _bad("Not a date and time") from None
    if at > now + timedelta(minutes=5):
        raise _bad("That is in the future. Log a post once it is out")
    mine = [p for p in posts() if p["ch"] == ch["id"]]
    if not body.get("force"):
        if body.get("n") != len(mine):
            raise HTTPException(409, "The log of this channel changed since you opened this. It may already be posted")
        free = free_at(ch, [t for t in (_utc(p["at"]) for p in mine) if t <= at])
        if free and free > at:
            lim = ch["limit"]
            raise HTTPException(409, f"{ch['name']} allows {lim['n']} in {lim['days']} days: the next one is free on {free:%d %b, %H:%M} UTC")
    pid = f"{int(now.timestamp() * 1000):x}-{len(mine)}"
    db.add_entry("adpost", pid, {"id": pid, "ch": ch["id"], "chname": ch["name"], "at": at.isoformat(), "by": me["forum_uid"],
                                 "ad": _str(body.get("title"), 100), "url": clean_url(body.get("url"))}, me["forum_uid"])
