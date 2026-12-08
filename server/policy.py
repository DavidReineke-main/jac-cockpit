"""Rules a superior sets for the posts below them (entry type `policy`): actions denied, pages hidden, tasks and forms.

Keys: '<tier>' or '<tier>:<unit>' with tier self < fl < sq; only someone of a higher tier who covers the unit sets them.
"""
from __future__ import annotations

import json
import re

import httpx
from fastapi import HTTPException

from . import db
from .access import base_sq, covers, flight_code, top_tier
from .sheets import http

TIER = {"self": 1, "fl": 2, "sq": 3}
TIER_NAME = {v: k for k, v in TIER.items()}
POLICY_UNITS = {"No. 18", "No. 662", "ALIC", "18A", "18B", "18C"}
DENIABLE = {"check", "submit", "receipt", "staffing", "setting", "roles"}
PAGES = {"orbat", "admin", "prep", "loa", "setup", "admin.cycle", "admin.nights", "admin.fillins", "admin.roster", "admin.vehicles", "admin.presets"}
EVERY = {"night", "week", "once"}


def empty_policy() -> dict:
    return {"deny": [], "hide": [], "tasks": [], "integrations": [], "note": ""}


def can_set_policy(roles: list[dict], key: str) -> bool:
    tier, _, unit = key.partition(":")
    if tier not in TIER or top_tier(roles) <= TIER[tier]:
        return False
    if not unit:
        return any(r["scope"] == "all" for r in roles)
    return unit in POLICY_UNITS and covers(roles, unit)


def may_preview(roles: list[dict], tier: str, units: set[str]) -> bool:
    """Only posts below your own, in units you cover (all units: JAC HQ)."""
    top = top_tier(roles)
    if tier not in TIER or top <= TIER[tier] or not units <= POLICY_UNITS:
        return False
    if units and not any(covers(roles, u) for u in units):
        return False
    return bool(units) or top >= 4


def policy_for(tiers: set[str], units: set[str]) -> dict:
    """The rules for a post: those for its whole tier, then per unit, merged."""
    pols = db.latest_by_key("policy")
    out = empty_policy()
    for t in ("sq", "fl", "self"):
        if t not in tiers:
            continue
        for key in [t] + [f"{t}:{u}" for u in sorted(units)]:
            p = pols.get(key)
            if not p:
                continue
            out["deny"] = sorted(set(out["deny"]) | set(p.get("deny", [])))
            out["hide"] = sorted(set(out["hide"]) | set(p.get("hide", [])))
            for field in ("tasks", "integrations"):
                have = {x["id"] for x in out[field]}
                out[field] += [x for x in p.get(field, []) if x["id"] not in have]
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
    top = top_tier(roles)
    return policy_for({TIER_NAME[top]} if top in TIER_NAME else set(), units)


# ---------- cleaning what is saved ----------
def _str(v, n: int) -> str:
    return str(v or "").strip()[:n]


def _slug(v, n: int) -> str:
    return re.sub(r"[^a-z0-9-]", "", _str(v, n).lower())


def _google_url(u: str, kind: str) -> str:
    m = re.match(r"^https://docs\.google\.com/(forms|spreadsheets)/", str(u))
    if not m or (kind == "form") != (m.group(1) == "forms"):
        raise HTTPException(400, "Only Google Forms and Sheets links are allowed")
    return str(u)[:400]


def clean_policy(p) -> dict:
    if not isinstance(p, dict):
        raise HTTPException(400, "Rules must be an object")
    out = empty_policy()
    out["deny"] = sorted({d for d in p.get("deny", []) if d in DENIABLE})
    out["hide"] = sorted({d for d in p.get("hide", []) if d in PAGES})
    out["note"] = _str(p.get("note"), 300)
    ids = set()
    for it in (p.get("integrations") or [])[:20]:
        iid = _slug(it.get("id"), 30) or "i" + str(len(ids) + 1)
        kind = it.get("kind")
        if kind not in ("form", "sheet") or iid in ids:
            continue
        ids.add(iid)
        x = {"id": iid, "kind": kind, "title": _str(it.get("title"), 80) or iid, "url": _google_url(it.get("url"), kind)}
        if kind == "form" and isinstance(it.get("schema"), dict):
            x["schema"] = _clean_schema(it["schema"])
        out["integrations"].append(x)
    tids = set()
    for t in (p.get("tasks") or [])[:30]:
        tid = _slug(t.get("id"), 30) or "t" + str(len(tids) + 1)
        if tid in tids or not _str(t.get("title"), 100):
            continue
        tids.add(tid)
        url = _str(t.get("url"), 300)
        if url and not re.match(r"^https?://", url):
            url = ""
        out["tasks"].append({"id": tid, "title": _str(t.get("title"), 100), "note": _str(t.get("note"), 300), "integration": _str(t.get("integration"), 30),
                             "url": url, "every": t.get("every") if t.get("every") in EVERY else "week", "required": bool(t.get("required"))})
    return out


def _clean_schema(sc: dict) -> dict:
    if not re.fullmatch(r"https://docs\.google\.com/forms/d/e/[\w-]+/formResponse", str(sc.get("action", ""))):
        raise HTTPException(400, "Form action is not a Google Forms address")
    fields = []
    for f in (sc.get("fields") or [])[:30]:
        if f.get("type") not in ("text", "choice", "date") or not re.fullmatch(r"\d{1,12}", str(f.get("entry", ""))):
            raise HTTPException(400, "Form field not supported")
        fields.append({"key": "f" + str(f["entry"]), "entry": str(f["entry"]), "type": f["type"], "label": _str(f.get("label"), 120),
                       "required": bool(f.get("required")), "options": [_str(o, 100) for o in (f.get("options") or [])[:60]]})
    return {"action": sc["action"], "fields": fields}


# ---------- Google Forms ----------
async def inspect_form(url: str) -> dict:
    """The fields of a public Google Form, read from its page."""
    if not re.match(r"^https://(docs\.google\.com/forms/|forms\.gle/)", url):
        raise HTTPException(400, "Paste a Google Forms link")
    r = await http().get(url)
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


def form_date(entry: str, d) -> dict[str, str]:
    """A date as Google Forms expects it: three fields."""
    return {f"entry.{entry}_year": str(d.year), f"entry.{entry}_month": str(d.month), f"entry.{entry}_day": str(d.day)}


async def post_form(action: str, data: dict[str, str]) -> bool:
    """Send a filled-in form to Google; True when Google took it."""
    try:
        r = await http().post(action, data=data)
    except httpx.HTTPError:
        return False
    return r.status_code == 200


NLP_PROMPT = """You turn an instruction from a unit commander into a rule set for a squadron admin web app. Answer with ONE JSON object and nothing else.
Schema:
{"deny": [subset of "check","submit","receipt","staffing","setting","roles"],  // actions the people below are NOT allowed to do
 "hide": [subset of "orbat","admin","prep","loa","setup"],                       // pages hidden for them
 "note": "short message shown to them, or empty",
 "integrations": [{"id":"short-id","kind":"form"|"sheet","title":"...","url":"https://docs.google.com/..."}],
 "tasks": [{"id":"short-id","title":"what they must do","note":"details","integration":"id of an integration or empty","url":"optional link","every":"night"|"week"|"once","required":true|false}]}
Only use links that appear in the instruction or the current rules. Never invent URLs. Keep what the current rules already contain unless the instruction changes it.
"""
