"""RLC presets (the Ratworks Royal Logistics Corps store): kept in the cockpit (setting 'presets', JAC HQ);
until first saved, read from the presets document (an RLC export string)."""
from __future__ import annotations

import re
import time

from . import cefo as matcher
from . import config, db
from .loadouts import column_items, stores_of
from .sheets import doc_text
from .vehicles import column, column_key, night_coys, night_setting

_pdoc: dict = {"at": 0.0, "text": None}
AB = re.compile(r"\bA\s*/\s*B\b")


def parse_rlc(text: str) -> list[dict]:
    """'RLC-presets!^Name!class!qty!...' -> [{name, items: [[class, qty]]}]"""
    parts = text.strip().lstrip("﻿").split("!")
    out, i = [], 1 if parts and parts[0].strip().lower() == "rlc-presets" else 0
    while i < len(parts):
        x = parts[i].strip()
        if x.startswith("^"):
            out.append({"name": x[1:].strip(), "items": []})
            i += 1
            continue
        if out and x and i + 1 < len(parts):
            try:
                out[-1]["items"].append([x, int(float(parts[i + 1]))])
            except ValueError:
                pass
        i += 2
    return out


def preset_id(name: str, taken: set) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") or "preset"
    k, n = base, 2
    while k in taken:
        k, n = f"{base}-{n}", n + 1
    taken.add(k)
    return k


async def preset_list() -> tuple[list[dict], str]:
    own = db.latest_setting("presets")
    if isinstance(own, dict) and isinstance(own.get("list"), list):
        return own["list"], "cockpit"
    if _pdoc["text"] is None or time.time() - _pdoc["at"] > config.CACHE_SECONDS:
        text = await doc_text(config.PRESETS_DOC)
        if text is not None:
            _pdoc.update(at=time.time(), text=text)
    taken: set = set()
    out = [{"id": preset_id(p["name"], taken), "col": None, "req18": bool(re.search(r"chinook", p["name"], re.I)),
            "sheet": bool(re.search(r"chinook", p["name"], re.I)), **p}
           for p in parse_rlc(_pdoc["text"] or "")]
    # not saved in the cockpit yet: link each preset to its stores column by name, so the Stores page shows its vehicle
    # (spawn) and the RLC export adds its identifier (the same guess the Setup editor prefills)
    cols = await stores_columns()
    for p in out:
        p["col"] = p["col"] or guess_col(p["name"], cols)
    return out, "doc"


async def find_preset(pid: str) -> dict | None:
    return next((x for x in (await preset_list())[0] if x["id"] == pid), None)


# ---------- a preset's name to its stores column, as prGuess in the page ----------
_PR_ALIAS = {"plt": "platoon", "sgt": "sergeant", "coy": "coy", "mech": "mechanised section commanders", "guns": "fsg",
             "med": "med medical company", "cqms": "cqsm cqms", "csm": "csm company sergeant major", "chinook": "chinook"}
_PR_STOP = {"stores", "no", "boxes", "the", "of", "vehicle", "1", "2", "3", "7", "/"}


def _pr_words(t: str) -> set[str]:
    ws = re.sub(r"[^a-z0-9/ ]+", " ", t.lower().replace("3med", "3 med")).split()
    return {x for w in ws for x in [w, *_PR_ALIAS.get(w, "").split()] if x and x not in _PR_STOP}


def guess_col(name: str, cols: list[tuple[str, str]]) -> str | None:
    """'A/B COY PLT SGT' -> the A/B Coy Stores column of the Platoon Sgt."""
    want = _pr_words(name)
    best, score = None, 0.0
    for key, words in cols:
        sc = len(want & _pr_words(words)) / len(want) if want else 0
        if sc > score:
            best, score = key, sc
    return best if score >= 0.6 else None


async def stores_columns() -> list[tuple[str, str]]:
    """Every stores column (FSG crates left out) as (gid|vk, words): tab, position in the vehicle list, the sheet's words."""
    cache: dict = {}
    first = await stores_of("", cache)
    out, seen = [], set()
    for t in (first or {}).get("tabs") or []:
        st = await stores_of(t["gid"], cache)
        if not st:
            continue
        veh = (st.get("spawn") or {}).get("veh") or {}
        for n, v in enumerate(st["vehicles"]):
            if re.search(r"ammo\s*/\s*equipment|^crates$", f"{v['role']} {v['unit']}", re.I) or re.match(r"^crates$", v["unit"], re.I):
                continue
            vk = column_key(n, v)
            key = f"{t['gid']}|{vk}"
            if key in seen:
                continue
            seen.add(key)
            pos = (veh.get(vk) or {}).get("pos")
            dup = pos and any(k != vk and (x or {}).get("pos") == pos for k, x in veh.items())
            sheet = " / ".join(x for x in ("" if re.match(r"^stores$", v["unit"], re.I) else v["unit"], v["role"]) if x)
            out.append((key, f"{t['name']} {pos if pos and not dup else v['role']} {sheet}"))
    return out


# ---------- the RLC export ----------
def ident_of(stores: dict, vk: str, coy: str | None) -> list[str]:
    """The identifiers set for a stores column (Setup), for that company on the A/B Coy tab."""
    v = column(stores, vk)
    if not v:
        return []
    night = night_setting(stores["tab"]["gid"], night_coys(stores["tab"]["name"]), coy)
    picks = (night.get("veh") or {}).get(vk, {}).get("picks", {})
    seen: dict = {}
    out = []
    for ln in v["lines"]:
        k = " ".join(ln["text"].lower().split())
        seen[k] = seen.get(k, 0) + 1
        key = k if seen[k] == 1 else f"{k}#{seen[k]}"
        if ln.get("ident") and picks.get(key):
            out.append(picks[key])
    return out


async def presets_rlc(only: str = "", coy: str = "") -> dict:
    """The presets as one RLC string, each with its vehicle's identifier; a preset of the A/B Coy stores once for each
    company ('A/B' in its name becomes A or B)."""
    lst, _ = await preset_list()
    cache: dict = {}
    out, n = ["RLC-presets"], 0
    for p in lst:
        if only and p["id"] != only:
            continue
        variants = [(p["name"], None)]
        stores = None
        items0 = p["items"]
        if p.get("col"):
            gid, vk = p["col"].split("|", 1)
            stores = await stores_of(gid, cache)
            if stores and p.get("sheet"):
                # this preset follows the stores sheet (the master): its column as the sheet has it now
                items0 = column_items(stores, vk)
            if stores and (stores.get("night") or {}).get("coys"):
                cs = [coy] if coy in stores["night"]["coys"] else stores["night"]["coys"]
                variants = [(AB.sub(c, p["name"]) if AB.search(p["name"]) else f"{p['name']} {c} Coy", c) for c in cs]
        for name, c in variants:
            items = [list(x) for x in items0]
            if stores:
                have = {x[0].lower() for x in items}
                items += [[i, 1] for i in ident_of(stores, vk, c) if i.lower() not in have]
            out.append("^" + re.sub(r"[!^]", "", name))
            for cls, q in items:
                if q > 0 and not re.search(r"[!^]", cls):
                    out += [cls, str(int(q))]
            n += 1
    return {"text": "!".join(out), "count": n}


async def presets_view(can_edit: bool, can_request: bool) -> dict:
    """Everything Setup › Stores shows of the presets: the list, each sheet-linked column as the sheet has it, open change
    requests (presetreq|<id>) and item names."""
    lst, source = await preset_list()
    reqs = {}
    for k, v, ts, uid in db.history("setting", "presetreq|"):
        reqs[k.split("|", 1)[1]] = {**(v or {}), "ts": ts, "uid": uid} if v else None
    reqs = {k: v for k, v in reqs.items() if v}
    cache: dict = {}
    sheet = {}
    for p in lst:
        if p.get("col"):
            gid, vk = p["col"].split("|", 1)
            st = await stores_of(gid, cache)
            if st:
                sheet[p["id"]] = column_items(st, vk)
    cat = matcher.catalog()["by"]
    classes = ({c for p in lst for c, _ in p["items"]} | {c for r in reqs.values() for c, _ in r.get("items", [])}
               | {c for x in sheet.values() for c, _ in x})
    # items typed in by hand (label and class name, not in the arsenal list) keep the label they were given
    labels = {**{c: n for r in reqs.values() for c, n in (r.get("labels") or {}).items()}, **((db.latest_setting("presets") or {}).get("labels") or {})}
    names = {c: (cat.get(c.lower()) or {}).get("n") or labels.get(c) for c in classes}
    return {"list": lst, "sheet": sheet, "source": source, "doc": f"https://docs.google.com/document/d/{config.PRESETS_DOC}/edit",
            "requests": reqs, "names": names, "labels": labels, "can_edit": can_edit, "can_request": can_request}
