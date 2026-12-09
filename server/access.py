"""Who may do what. Posts come from the ORBAT rows of the signed-in person and become roles with a scope:

all              JAC HQ
sq:<squadron>    a squadron's IC or 2IC (No. 18, No. 662, ALIC)
fl:<18A|18B|18C> a No. 18 Flight IC or 2IC
night:<662|ALIC> the CPG / JTAC who runs that unit's night (staffing and checklist)
crew:<flight>    No. 18 aircrew ranks; the Flight IC can hand them the casualty and reinsert (MERT) report
act:<flight>:<date>  Night IC / 2IC named in that night's staffing, for that night's admin only
self             everyone else
"""
from __future__ import annotations

import re
from datetime import datetime, timedelta

from . import db

SQ_OF_ROLEKEY = {"18": "No. 18", "662": "No. 662", "ALIC": "ALIC"}
CREW_RANKS = {"SuT", "A/SAcr", "SAcr", "FSAcr", "MAcr"}
# check keys anyone acting as Night IC / 2IC may use, besides their own night's date
ACTING_CHECKS = ("casualty", "fill", "submit", "receipt")

# Positions by rank (Setup), ranks as in the course tracker (No. 18 pilots: AS2 > Off Cdt > Plt Off > Fg Off): which ranks may be put in a position of a unit's staffing. Positions not listed are free
POS_DEFAULT = {
    "18": {"Pilot": ["Sqn Ldr", "Flt Lt", "Fg Off", "Plt Off"],
           "Co-Pilot": ["Sqn Ldr", "Flt Lt", "Fg Off", "Plt Off", "Off Cdt", "AS2", "MAcr", "FSAcr", "SAcr", "A/SAcr"],
           "Loadmaster": ["Sqn Ldr", "Flt Lt", "Fg Off", "Plt Off", "Off Cdt", "AS2", "MAcr", "FSAcr", "SAcr", "A/SAcr", "SuT"],
           "Night IC": ["Sqn Ldr", "Flt Lt", "Fg Off", "Plt Off", "MAcr", "FSAcr"],
           "Night 2IC": ["Sqn Ldr", "Flt Lt", "Fg Off", "Plt Off", "Off Cdt", "MAcr", "FSAcr", "SAcr"]},
    "662": {"Pilot": ["Sqn Ldr", "Flt Lt", "Fg Off", "Plt Off", "Lt", "2Lt", "SSgt", "Sgt", "Cpl"],
            "CPG": ["Sqn Ldr", "Flt Lt", "Fg Off", "Plt Off", "Lt", "2Lt", "SSgt", "Sgt", "Cpl", "Air Tpr"]},
    "ALIC": {"JTAC": ["Sqn Ldr", "Sgt", "Cpl", "LCpl"], "FAC": ["Sqn Ldr", "Sgt", "Cpl", "LCpl", "AS2"]},
}

# Access by rank (Setup): rows as in the page's RANKS, columns as its PERMS. Older matrices had one Night prep column (6 columns)
RANK_ROWS = {"18": ["Flt Lt", "Flt Lt", "Fg Off", "Plt Off", "Off Cdt", "MAcr", "FSAcr", "SAcr", "A/SAcr"]}
PERM_COL = {"casualty": 5}


# ---------- names ----------
def key_of(v: str | None) -> str:
    """A name reduced to letters and digits, for comparing names typed in different ways."""
    return re.sub(r"[^a-z0-9]", "", (v or "").lower())


def name_keys(p: dict) -> set[str]:
    return {key_of(f"{p['rank']}. {p['name']}"), key_of(p["name"])} - {""}


def split_rank(v: str) -> tuple[str, str]:
    """'AS2. L. Noble' -> ('AS2', 'L. Noble'); a name without a rank -> ('', name). Same rule as splitRank in the page."""
    m = re.match(r"^(.*?)\.?\s+([A-Z]\.\s.*)$", " ".join((v or "").split()))
    return (m.group(1).strip().rstrip("."), m.group(2)) if m else ("", (v or "").strip())


def who_keys(v: str | None) -> set[str]:
    """Keys of a name as typed in the staffing: with its rank and without (someone may fly with another rank for one night)."""
    return {key_of(v), key_of(split_rank(v)[1])} - {""}


# ---------- roles from the ORBAT ----------
def base_sq(sq: str) -> str:
    return re.sub(r" (Crew |Pilots )?Reserve$", "", sq)


def flight_code(p: dict) -> str | None:
    m = re.match(r"^([ABC]) Flight", p["fl"] or "")
    return "18" + m.group(1) if m else None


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
            roles += _no18_roles(p, roles)
        elif sq == "No. 662":
            roles.append(_no662_role(p))
        elif sq == "ALIC":
            roles.append(_alic_role(p))
    return roles


def _no18_roles(p: dict, before: list[dict]) -> list[dict]:
    fc = flight_code(p)
    out = []
    if p["pos"] == "In Command":
        out.append({"scope": "sq:No. 18", "title": "No. 18 Squadron OC"})
    if p["rank"] == "MAcr":
        out.append({"scope": "sq:No. 18", "title": "No. 18 Squadron 2IC"})
    if p["rank"] in ("Flt Lt", "Fg Off") and fc:
        out.append({"scope": f"fl:{fc}", "title": f"No. 18 {fc[-1]} Flight IC"})
    if p["rank"] == "FSAcr" and fc:
        out.append({"scope": f"fl:{fc}", "title": f"No. 18 {fc[-1]} Flight 2IC"})
    if not any(r["scope"] != "self" for r in before + out):
        if p["rank"] in CREW_RANKS and fc:
            # crew ranks of a flight: the Flight IC can hand them the casualty and reinsert (MERT) reports
            out.append({"scope": f"crew:{fc}", "title": f"No. 18 {fc[-1]} Flight aircrew", "rank": p["rank"]})
        else:
            out.append({"scope": "self", "title": "No. 18 aircrew"})
    return out


def _no662_role(p: dict) -> dict:
    if p["rank"] in ("Lt", "2Lt"):
        return {"scope": "sq:No. 662", "title": "No. 662 Squadron IC"}
    if p["rank"] == "SSgt":
        return {"scope": "sq:No. 662", "title": "No. 662 Squadron 2IC"}
    if p["rank"] == "Sgt":
        return {"scope": "sq:No. 662", "title": "No. 662 Night IC"}
    if re.search(r"gunner|cpg", p["pos"] or "", re.I):
        # the CPG of the night is the 662 Night IC: staffing and checklist for 662
        return {"scope": "night:662", "title": "No. 662 Night IC (CPG)"}
    return {"scope": "self", "title": "No. 662"}


def _alic_role(p: dict) -> dict:
    if p["rank"] == "Sgt" or p["pos"] == "In Command":
        return {"scope": "sq:ALIC", "title": "ALIC Squadron IC"}
    if p["rank"] == "Cpl":
        return {"scope": "sq:ALIC", "title": "ALIC Squadron 2IC"}
    if p["pos"] == "JTAC" or p["rank"] == "LCpl":
        # the JTAC of the night runs ALIC: staffing and checklist for ALIC
        return {"scope": "night:ALIC", "title": "ALIC JTAC"}
    return {"scope": "self", "title": "ALIC"}


def acting_roles(rows: list[dict]) -> list[dict]:
    """Whoever the staffing of a No. 18 night names as Night IC or Night 2IC acts in that post for that night only:
    its admin (checklists, report, casualty and reinsert, receipts), not its staffing or any setting."""
    if not rows:
        return []
    mine = set().union(*(name_keys(p) for p in rows))
    lo, hi = (datetime.now() - timedelta(days=10)).strftime("%Y-%m-%d"), (datetime.now() + timedelta(days=21)).strftime("%Y-%m-%d")
    out = []
    for key, st in db.latest_by_key("staffing").items():
        date, unit = key.split("|")
        if not st or not unit.startswith("18") or not lo <= date <= hi:
            continue
        for f, post in (("ic", "Flight IC"), ("ic2", "Flight 2IC")):
            if who_keys(st.get(f)) & mine:
                out.append({"scope": f"act:{unit}:{date}", "title": f"{'Night IC' if f == 'ic' else 'Night 2IC'}, {unit} {date}", "post": post})
    return out


def acting_dates(roles: list[dict]) -> set[str]:
    return {r["scope"].split(":")[2] for r in roles if r["scope"].startswith("act:")}


# ---------- tiers and predicates ----------
def scopes_of(roles: list[dict]) -> set[str]:
    return {r["scope"] for r in roles}


def role_tier(scope: str) -> int:
    return 4 if scope == "all" else 3 if scope.startswith("sq:") else 2 if scope.startswith(("fl:", "night:")) else 1


def top_tier(roles: list[dict]) -> int:
    return max((role_tier(r["scope"]) for r in roles), default=0)


def is_hq(roles: list[dict]) -> bool:
    return "all" in scopes_of(roles)


def is_jac_hq(me: dict | None) -> bool:
    return bool(me) and is_hq(me.get("roles", []))


def is_sqn_hq(roles: list[dict]) -> bool:
    """Squadron HQ and above: JAC HQ (all) or a squadron lead (sq:...)."""
    return any(r["scope"] == "all" or r["scope"].startswith("sq:") for r in roles)


def in_command(me: dict | None) -> bool:
    """JAC HQ, a Squadron HQ or a Flight IC / 2IC."""
    return bool(me) and any(r["scope"] == "all" or r["scope"].startswith(("sq:", "fl:")) for r in me.get("roles", []))


def can_vehlist(me: dict | None) -> bool:
    """The vehicle list and the Chinook preset requests: No. 18 Squadron HQ and JAC HQ."""
    return bool(me) and any(r["scope"] in ("all", "sq:No. 18") for r in me.get("roles", []))


def can_fix(me: dict | None) -> bool:
    """Arsenal matching and the stores of a night: Squadron HQs and JAC HQ only (the player's own 'or' choices are not edits)."""
    return bool(me) and is_sqn_hq(me.get("roles", []))


def covers(roles: list[dict], unit: str) -> bool:
    sc = scopes_of(roles)
    if "all" in sc:
        return True
    if unit.startswith("18"):
        return "sq:No. 18" in sc or "fl:" + unit in sc
    return "sq:" + unit in sc or "night:" + unit in sc


# ---------- settings that shape access ----------
def duty_holder(flight: str, part: str) -> str:
    """Which post a Flight IC gave a night prep part (Setup › Duties): 'Flight IC', 'Flight 2IC', 'Crew' or ''."""
    return (db.latest_setting(f"duty|{flight}") or {}).get(part, "")


def rank_may(unit: str, rank: str, part: str) -> bool:
    """Whether the rank matrix of a squadron gives a rank this Night prep part (only the casualty and reinsert part is used for aircrew)."""
    rows = RANK_ROWS.get(unit, [])
    if rank not in rows:
        return False
    m = db.latest("roles", unit)
    if not isinstance(m, list):
        return False
    i = rows.index(rank)
    r = m[i] if i < len(m) else []
    col = PERM_COL[part] if len(r) > 6 else 2
    return bool(r[col]) if col < len(r) else False


def pos_ranks(unit: str) -> dict:
    k = "18" if unit.startswith("18") else unit
    v = db.latest_setting(f"posranks|{k}")
    return v if isinstance(v, dict) else POS_DEFAULT.get(k, {})


def staffing_problems(key: str, st, ppl: list[dict]) -> list[str]:
    """Names put in a position their rank does not allow. Names not in the ORBAT can not be checked and pass."""
    if not isinstance(st, dict):
        return []
    unit = key.split("|")[-1]
    allowed = pos_ranks(unit)

    def rank_of(v):
        # ORBAT people only; a rank typed with the name is their rank for this night
        kv = key_of(v)
        hit = [p for p in ppl if kv and kv in name_keys(p)] or [p for p in ppl if who_keys(v) & {key_of(p["name"])}]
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


# ---------- what a post may change ----------
def can_edit(roles: list[dict], etype: str, key: str) -> bool:
    """Staffing, checklists, settings and access entries. Policies are checked by policy.can_set_policy."""
    scopes = scopes_of(roles)
    if "all" in scopes:
        return True
    command = [s for s in scopes if s != "self" and not s.startswith(("crew:", "act:"))]
    if etype == "check":
        return bool(command) or _acting_may_check(scopes, key) or (key == "casualty" and _crew_may_report(roles))
    if etype in ("staffing", "assign"):
        unit = key.split("|")[-1]
        if unit in ("662", "ALIC"):
            return "sq:" + SQ_OF_ROLEKEY[unit] in scopes or f"night:{unit}" in scopes
        return f"fl:{unit}" in scopes or "sq:No. 18" in scopes
    if etype == "setting":
        if key.startswith(("posranks|", "sqduty|", "staff|")):
            sq = SQ_OF_ROLEKEY.get(key.split("|")[1])
            return bool(sq) and ("sq:" + sq) in scopes
        if key.startswith(("cas|", "duty|")):
            unit = key.split("|")[1]
            return f"fl:{unit}" in scopes or "sq:No. 18" in scopes
        return "sq:No. 18" in scopes
    if etype == "roles":
        return "sq:" + SQ_OF_ROLEKEY.get(key, "?") in scopes
    return False  # cycle: JAC HQ only


def _acting_may_check(scopes: set[str], key: str) -> bool:
    # the Night IC or 2IC of a night (set in its staffing) does that night's admin: checklists, reports, receipts
    acting = {s.split(":")[2] for s in scopes if s.startswith("act:")}
    return bool(acting) and (key in acting or key in ACTING_CHECKS)


def _crew_may_report(roles: list[dict]) -> bool:
    # aircrew send the casualty and reinsert report when their Flight IC gave that part to the crew, or their rank has it
    crew = [r for r in roles if r["scope"].startswith("crew:")]
    return any(duty_holder(r["scope"][5:], "casualty") == "Crew" for r in crew) or \
        any(rank_may("18", r.get("rank", ""), "casualty") for r in crew)


def only_acting(roles: list[dict], form: str) -> bool:
    """True when nothing but a Night IC/2IC role allows sending this form."""
    plain = [r for r in roles if not r["scope"].startswith("act:")]
    return any(r["scope"].startswith("act:") for r in roles) and not can_edit(plain, "check", form)
