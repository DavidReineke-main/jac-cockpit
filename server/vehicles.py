"""Which vehicle each stores column is, and the identifiers set per company night."""
from __future__ import annotations

import re
import time

from . import cefo as matcher
from . import config, db
from .sheets import doc_text

_vdoc: dict = {"at": 0.0, "rows": None}


async def vehicle_rows(max_age: int = config.CACHE_SECONDS) -> tuple[list[dict], str]:
    """The vehicle list: as edited in the cockpit (setting 'vehlist'); until then as read from the Google Doc."""
    own = db.latest_setting("vehlist")
    if isinstance(own, dict) and isinstance(own.get("rows"), list):
        return [dict(r) for r in own["rows"]], "cockpit"
    return [dict(r) for r in await vehicle_doc(max_age)], "doc"


async def vehicle_doc(max_age: int = config.CACHE_SECONDS) -> list[dict]:
    if _vdoc["rows"] is not None and time.time() - _vdoc["at"] < max_age:
        return _vdoc["rows"]
    text = await doc_text(config.VEHICLE_DOC)
    if text is not None:
        _vdoc.update(at=time.time(), rows=matcher.parse_vehicle_doc(text))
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
    return db.latest_setting(f"stnight|{gid}|{key}") or (db.latest_setting(f"stnight|{gid}|std") if coys else None) or {}


def coys_of_tab(name: str) -> list[str] | None:
    """The companies a stores tab is for: 'A/B Coy Stores' -> A/B Coy, 'C Coy Stores' -> C Coy, others (FSG, JAC) -> all."""
    m = re.match(r"^\s*([A-Z](?:\s*/\s*[A-Z])*)\s+Coy\b", name, re.I)
    return [m.group(1).replace(" ", "").upper() + " Coy"] if m else None


def column_key(n: int, v: dict) -> str:
    """How a stores column (vehicle) is named in settings: '<index>|<unit> / <role>'."""
    return f"{n}|{v['unit']} / {v['role']}"


def column(stores: dict, vk: str) -> dict | None:
    return next((v for n, v in enumerate(stores["vehicles"]) if column_key(n, v) == vk), None)


async def spawn_answer(pick: dict, vehicles: list[dict], fresh: bool = False) -> dict:
    """Per stores column the position of the vehicle list it is (set in Setup as stspawn|<gid>|<vk>, '' = none; else matched
    by name), and per company the vehicle of that position with the class each mission's spawner has."""
    sp = matcher.spawn_families()
    rows, source = await vehicle_rows(30 if fresh else config.CACHE_SECONDS)
    for r in rows:
        # a row edited in the cockpit names its vehicle family; one from the document has vehicle and type to resolve
        r["fam"] = r.get("fam") or matcher.resolve_family(r.get("vehicle", ""), r.get("type", ""), sp["fams"])
        f = sp["fams"].get(r["fam"]) if r["fam"] else None
        r["missions"] = {m: (f["missions"].get(m) if f else None) for m in sp["missions"]}
        r["classes"] = f["classes"] if f else []
    positions = list(dict.fromkeys(r["pos"] for r in rows))
    coys = coys_of_tab(pick["name"])
    veh = {}
    for n, v in enumerate(vehicles):
        vk = column_key(n, v)
        got = db.latest_setting(f"stspawn|{pick['gid']}|{vk}")
        pos = got if isinstance(got, str) else matcher.match_position(f"{v['unit']} {v['role']}", positions)
        veh[vk] = {"pos": pos or None, "set": isinstance(got, str),
                   "by": [r for r in rows if pos and r["pos"] == pos and (coys is None or r["coy"] in coys)]}
    return {"missions": sp["missions"], "doc": f"https://docs.google.com/document/d/{config.VEHICLE_DOC}/edit", "rows": rows,
            "source": source, "positions": positions, "coys": coys, "veh": veh}


def vehicle_families() -> dict:
    """Every vehicle family with what each mission's spawner has (only families we spawn or own)."""
    sp = matcher.spawn_families()
    return {f: {"missions": {m: x["c"] for m, x in v["missions"].items()}, "classes": v["classes"]} for f, v in sp["fams"].items()
            if v["missions"] or any(c.lower().startswith("4ib_") for c in v["classes"])}
