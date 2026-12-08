"""Google Forms filled in for a member (fill-ins, casualty and reinsert), forms a superior assigned (integrations),
and the rules editor's helpers."""
from __future__ import annotations

import asyncio
import json
import re
import threading
from datetime import datetime

from fastapi import APIRouter, HTTPException, Request

from .. import config, db
from ..access import acting_dates, can_edit, only_acting, top_tier
from ..auth import deny_if_ruled_out, require_member
from ..policy import NLP_PROMPT, clean_policy, empty_policy, form_date, inspect_form, may_preview, policy_for, post_form
from ..sheets import forget, squash

router = APIRouter()
_submit_lock = threading.Lock()


def _form_data(form: str, spec: dict, body: dict, d: datetime) -> dict[str, str]:
    data = form_date(spec["date"]["date"], d)
    for key, fid in spec["choice"].items():
        v = str(body.get(key, ""))
        if v not in config.FORM_CHOICES[form][key]:
            raise HTTPException(400, f"Invalid {key}")
        data[f"entry.{fid}"] = v
    for key, fid in spec["text"].items():
        v = str(body.get(key, "")).strip()
        if not v or len(v) > 60 or (form == "casualty" and not v.isdigit()):
            raise HTTPException(400, f"Invalid {key}")
        data[f"entry.{fid}"] = v
    return data


@router.post("/api/submit/{form}")
async def submit_form(form: str, request: Request):
    me = await require_member(request)
    spec = config.FORMS.get(form)
    if not spec:
        raise HTTPException(404)
    if not can_edit(me["roles"], "check", form) or "submit" in me["policy"]["deny"]:
        raise HTTPException(403, "Your post does not allow this")
    body = await request.json()
    try:
        d = datetime.strptime(str(body.get("date", "")), "%Y-%m-%d")
    except ValueError:
        raise HTTPException(400, "Date must be YYYY-MM-DD")
    if only_acting(me["roles"], form) and d.strftime("%Y-%m-%d") not in acting_dates(me["roles"]):
        raise HTTPException(403, "As Night IC or 2IC you send this only for your night")
    if abs((datetime.now() - d).days) > 60:
        raise HTTPException(400, "Date is too far from today")
    data = _form_data(form, spec, body, d)
    if form == "fill":
        # one fill-in per person and night, whatever units were picked
        fingerprint = "fill|" + squash(str(body.get("name", ""))).lower() + "|" + d.date().isoformat()
    else:
        fingerprint = form + "|" + json.dumps(sorted(data.items()))
    # the row is claimed before Google is asked, so a double click or two people at once cannot send it twice
    with _submit_lock:
        if db.has_entry("submit", fingerprint):
            raise HTTPException(409, "This was already sent from the cockpit")
        ts = db.add_entry("submit", fingerprint, body, me["forum_uid"])
    if not await post_form(spec["url"], data):
        db.delete_entries("submit", fingerprint)
        raise HTTPException(502, "Google did not accept the form")
    forget(spec["sheet"])
    if form == "fill":
        # remember where this person comes from, for the next time (reserves and outsiders are not in our ORBAT)
        db.add_entry("setting", "fillfrom|" + squash(str(body.get("name", ""))).lower(), str(body.get("from", "")), me["forum_uid"], ts)
    return {"ts": ts}


# ---------- forms a superior assigned (policy integrations) ----------
@router.post("/api/integration/inspect")
async def integration_inspect(request: Request):
    me = await require_member(request)
    if top_tier(me["roles"]) < 2:
        raise HTTPException(403, "Your post does not allow this")
    body = await request.json()
    return await inspect_form(str(body.get("url", "")).strip())


def _integration_data(integ: dict, vals: dict) -> dict[str, str]:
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
            data.update(form_date(f["entry"], d))
        else:
            data[f"entry.{f['entry']}"] = v
    return data


@router.post("/api/integration/submit")
async def integration_submit(request: Request):
    me = await require_member(request)
    deny_if_ruled_out(me, "submit")
    body = await request.json()
    integ = next((i for i in me["policy"]["integrations"] if i["id"] == body.get("id") and i.get("schema")), None)
    if not integ:
        raise HTTPException(404, "This form is not assigned to you")
    data = _integration_data(integ, body.get("values") or {})
    if not await post_form(integ["schema"]["action"], data):
        raise HTTPException(502, "Google did not accept the form")
    ts = db.now_iso()
    db.add_entry("submit", "custom|" + integ["id"] + "|" + ts, body, me["forum_uid"], ts)
    return {"ts": ts}


# ---------- the rules editor ----------
@router.get("/api/policy/preview")
async def policy_preview(request: Request, tier: str, units: str = ""):
    """What a lower post sees, so a superior can check the result before saving."""
    me = await require_member(request)
    us = {u for u in units.split(",") if u}
    if not may_preview(me["roles"], tier, us):
        raise HTTPException(403, "You can only look at posts below yours")
    return policy_for({tier}, us)


@router.post("/api/policy/draft")
async def policy_draft(request: Request):
    """Rules drafted from plain language by the root-owned helper /usr/local/bin/jac-nlp (through sudo)."""
    me = await require_member(request)
    if top_tier(me["roles"]) < 3:
        raise HTTPException(403, "Only squadron leads and above can use this")
    body = await request.json()
    text = str(body.get("text") or "").strip()[:3000]
    if not text:
        raise HTTPException(400, "Write what should change")
    prompt = f"{NLP_PROMPT}\nCurrent rules:\n{json.dumps(body.get('current') or empty_policy())[:6000]}\n\nInstruction:\n{text}\n"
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
