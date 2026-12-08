"""CEFO loadouts and vehicle stores: the CEFO spreadsheet's tabs read line by line and matched to Arma classes.

arsenal/catalog.json is built from the mod repo by tools/build_arsenal.py (every public arsenal item).
arsenal/cefo-aliases.json says what the CEFO's words mean; whatever it does not cover is matched by
display name. The page turns the result into an ACE arsenal import string.
"""
from __future__ import annotations

import csv
import io
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CATALOG = ROOT / "arsenal" / "catalog.json"
ALIASES = ROOT / "arsenal" / "cefo-aliases.json"
ALLOWED = ROOT / "arsenal" / "allowed.json"  # our missions' arsenal whitelist, tools/build_allowed.py
INFO = ROOT / "arsenal" / "cefo-info.json"  # what the CEFO's 'Important information' lines mean
CEFO_SHEET = "1DJ6_yLhpiLsliXvL1CsOXrYGPb3H5IaOqrPt-C05RAE"
CEFO_GID = "1293904544"  # JAC & 3 MED CEFO, the default
TAB_NAME = re.compile(r"JAC", re.I)  # the default tab of each kind is the JAC & 3 MED one
TAB_KIND = {"cefo": re.compile(r"CEFO", re.I), "stores": re.compile(r"STORES", re.I)}
TAB_SKIP = re.compile(r"MASTER|STORES.*CEFO|CEFO.*STORES", re.I)
DEFAULT_GID = {"cefo": CEFO_GID, "stores": "336011934"}
DEFAULT_NAME = {"cefo": "JAC & 3 MED CEFO", "stores": "JAC & 3 MED STORES"}

# offered when a CEFO column names no uniform, by unit
FREE_UNIFORM = {
    "No. 18": ["BZD_UBAC_RAF", "BZD_UBAC_Rolled_RAF", "Flight_Suit_RAF1_uniform_Pilot", "Flight_Suit_RAF1_uniform_Crew"],
    "No. 662": ["BZD_UBAC_AAC", "BZD_UBAC_Rolled_AAC", "Flight_Suit_AAC_uniform"],
    "ALIC": ["BZD_UBAC_RAFR", "BZD_UBAC_Rolled_RAFR", "BZD_UBAC_RAFR_JTAC", "BZD_UBAC_RAFR_FAC"],
    "Medical": ["BZD_UBAC_RAMS", "BZD_UBAC_Rolled_RAMS", "mpx_mtp_ramc_uniform"],
    "SCOTS DG": ["BZD_UBAC_SDG", "BZD_UBAC_Rolled_SDG", "UK3CB_BAF_U_CombatUniform_MTP"],
    "RYORKS": ["BZD_UBAC_RYorks", "BZD_UBAC_Rolled_RYorks", "UK3CB_BAF_U_CombatUniform_MTP"],
    "": ["UK3CB_BAF_U_CombatUniform_MTP", "UK3CB_BAF_U_CombatUniform_MTP_RM", "BZD_UBAC", "BZD_UBAC_Rolled"],
}
_cat: dict = {"mtime": None}
_allowed: dict = {"mtime": None, "set": set(), "cats": {}}


def allowed() -> dict:
    """The missions' arsenal whitelist: 'set' of lower-case classes, 'cats' as loadouts.sqf groups them (Helmets, Vests, ...)."""
    m = ALLOWED.stat().st_mtime if ALLOWED.exists() else None
    if m != _allowed["mtime"]:
        d = json.loads(ALLOWED.read_text()) if m else {}
        _allowed.update(mtime=m, set={c.lower() for c in d.get("all", [])}, cats=d.get("cats", {}), missions=d.get("missions", []))
    return _allowed
_rules: dict = {"mtime": None}


def catalog() -> dict:
    m = (CATALOG.stat().st_mtime if CATALOG.exists() else None, allowed()["mtime"])
    if m != _cat["mtime"]:
        items = json.loads(CATALOG.read_text())["items"] if m[0] else []
        by = {}
        for e in items:
            by.setdefault(e["c"].lower(), e)
        full: dict[str, list] = {}
        names: dict[str, list] = {}
        for e in items:
            full.setdefault(norm(e["n"], True), []).append(e)
            if e.get("short"):
                full.setdefault(norm(e["short"], True), []).append(e)
            names.setdefault(norm(e["n"]), []).append(e)
        for d in (full, names):
            for k in d:
                d[k] = sorted({id(e): e for e in d[k]}.values(), key=prefer)
        _cat.update(mtime=m, items=items, by=by, full=full, names=names, built=m[0])
    return _cat


OURS = re.compile(r"^(UK3CB_BAF_|BZD_|4IB_|ACE_|kat_|mpx_|RW_|STBX_|AMOP_|FISH_|Rev_|ACRE_|tsp_|LNX_)", re.I)
OTHER_SIDE = re.compile(r"^(\w+_)?[OI]_|_(O|I|ind|opf)_|^(CUP_|rhs|UK3CB_(?!BAF_))", re.I)


def prefer(e: dict) -> tuple:
    """Among items of the same name: what our missions' arsenal allows first, then our own mods, other factions and CUP/RHS last;
    the base weapon before its variants."""
    c = e["c"]
    side = 0 if OURS.match(c) else 2 if OTHER_SIDE.search(c) else 1
    return (c.lower() not in allowed()["set"], side, e.get("base", c) != c, len(c), c.lower())


def rules() -> list:
    m = ALIASES.stat().st_mtime
    if m != _rules["mtime"]:
        rs = json.loads(ALIASES.read_text())["rules"]
        for r in rs:
            r["rx"] = re.compile(r["match"], re.I)
            if r.get("like"):
                r["like_rx"] = re.compile(r["like"]["class"], re.I)
        _rules.update(mtime=m, list=rs)
    return _rules["list"]


def norm(s: str, keep_brackets: bool = False) -> str:
    """Lower case words, plural s dropped. Faction tags [BAF] always go; (…) only goes unless keep_brackets."""
    s = re.sub(r"\[[^\]]*\]" if keep_brackets else r"\[[^\]]*\]|\([^)]*\)", " ", s.lower())
    s = re.sub(r"[^a-z0-9]+", " ", s)
    return " ".join(w[:-1] if len(w) > 3 and w.endswith("s") and not w.endswith("ss") else w for w in s.split())


QTY = re.compile(r"^\s*(\d+)\s*x\s*", re.I)


def split_line(raw: str) -> tuple[int, str]:
    raw = " ".join(raw.split())
    m = QTY.match(raw)
    return (int(m.group(1)), raw[m.end():].strip()) if m else (1, raw.strip())


def guess(text: str) -> tuple[list[str], str]:
    """Classes for a line no rule covers: the exact display name (with, then without the bracket), else word overlap.
    Returns the classes and 'name' (exact) or 'guess'."""
    cat = catalog()
    for key, table in ((norm(text, True), "full"), (norm(text), "names")):
        hits = cat[table].get(key) if key else None
        if hits:
            ok = [e for e in hits if e["c"].lower() in allowed()["set"]]
            hits = ok or hits  # one name, several classes: the arsenal's own is the one
            return [e["c"] for e in hits[:6]], "name"
    words = set(norm(text, True).split())
    if not words:
        return [], "none"
    scored = []
    for k, es in cat["full"].items():
        kw = set(k.split())
        common = len(words & kw)
        if common and common >= max(1, len(words) - 1):
            scored.append((-common / len(words | kw), prefer(es[0]), es))
    scored.sort(key=lambda x: (x[0], x[1]))
    out = list(dict.fromkeys(e["c"] for _, _, es in scored[:4] for e in es[:3]))[:6]
    return out, "guess" if out else "none"


CHOOSE = re.compile(r"^\s*choose\s*:\s*", re.I)


def resolve(text: str) -> dict:
    """'Choose: A or B' / 'A/B': every alternative on its own if each one is known; else a rule for the whole line;
    else the alternatives as far as they match; else by name."""
    text = CHOOSE.sub("", text)
    parts = [p.strip() for p in re.split(r"\s+or\s+|(?<!\bw)\s*/\s*", text, flags=re.I) if p.strip()]
    each = []
    if len(parts) > 1:
        for p in parts:
            h = resolve_rule(p)
            if not h:
                g, how = guess(p)
                h = {"opts": g, "how": how}
            each.append(h)
    def union(hs):
        opts = list(dict.fromkeys(c for h in hs for c in h["opts"]))
        hows = {h["how"] for h in hs}
        return {"opts": opts, "how": "guess" if hows & {"guess", "none"} else "name" if "name" in hows else "rule"}
    if each and all(h["how"] in ("rule", "name") and h["opts"] for h in each):
        return union(each)
    hit = resolve_rule(text)
    if hit:
        return hit
    if each and any(h["opts"] for h in each):
        return union(each)
    g, how = guess(text)
    return {"opts": g, "how": how}


def resolve_rule(text: str) -> dict | None:
    cat = catalog()
    for r in rules():
        if r["rx"].search(text):
            opts = [c for c in r["pick"] if c.lower() in cat["by"]]
            if r.get("like"):
                opts += [e["c"] for e in cat["items"] if e["s"] == r["like"]["slot"] and r["like_rx"].search(e["c"]) and e["c"] not in opts]
            al = allowed()["set"]
            opts = sorted(opts, key=lambda c: al and c.lower() not in al)  # what the missions' arsenal has comes first
            out = {"opts": [cat["by"][c.lower()]["c"] for c in opts], "how": "skip" if r.get("skip") else "rule"}
            if r.get("with"):
                out["with"] = [cat["by"][c.lower()]["c"] for c in r["with"] if c.lower() in cat["by"]]
            if r.get("personal"):
                out["personal"] = True
            if r.get("note"):
                out["note"] = r["note"]
            if r.get("unsure"):
                out["unsure"] = True
            if r.get("like"):
                out["any"] = True  # any class of a family (vehicle identifiers): which one is not in the words
            missing = [c for c in r["pick"] + r.get("with", []) if c.lower() not in cat["by"]]
            if missing:
                out["missing"] = missing
            return out
    return None


NOT_ITEM = re.compile(r"^(total weight|weight\b|auxiliar(y|ies)$|optional$|notes?:?$)", re.I)


def expand(lines: list[dict]) -> list[dict]:
    """Resolve every line; a rule's 'with' classes (a weapon's light or suppressor) become lines of their own."""
    out = []
    for ln in lines:
        ln.update(resolve(ln["text"]))
        out.append(ln)
        for c in ln.pop("with", []):
            out.append({"qty": 1, "text": f"{catalog()['by'][c.lower()]['n']} (with {ln['text']})", "opts": [c], "how": "rule"})
    return out


def raw_cell(cell: str) -> str:
    """A cell as the sheet shows it: line breaks stay, spaces around lines go."""
    return "\n".join(x.strip() for x in cell.strip().splitlines())


def parse_cefo(text: str) -> list[dict]:
    """Columns under a header row. The role is in the row below, or in the header cell after a line break ('SCOTS DG\\nSniper')."""
    rows = list(csv.reader(io.StringIO(text)))
    head = next((i for i, r in enumerate(rows) if sum(1 for c in r if c.strip()) >= 2 and not any(QTY.match(c) for c in r if c.strip())), None)
    if head is None or head + 1 >= len(rows):
        return []
    units, names = rows[head], rows[head + 1]
    second = any(QTY.match(c) for c in names if c.strip()) is False and any(c.strip() for c in names)
    roles = []
    for c, unit in enumerate(units):
        unit = unit.strip()
        if not unit:
            continue
        role = names[c].strip() if second and c < len(names) else ""
        if not role:
            bits = [b.strip() for b in unit.splitlines() if b.strip()]
            unit, role = (bits[0], " ".join(bits[1:])) if len(bits) > 1 else (unit, unit)
        unit = " ".join(unit.split())
        lines, cells = [], []
        for r in rows[head + (2 if second else 1):]:
            # cells: every row of the column as the sheet has it, empty rows too (for change requests); ci: a line's row
            cell = r[c] if c < len(r) else ""
            cells.append(raw_cell(cell))
            if cell.strip():
                qty, t = split_line(cell)
                if not NOT_ITEM.search(t):
                    lines.append({"qty": qty, "text": t, "ci": len(cells) - 1})
        while cells and not cells[-1]:
            cells.pop()
        roles.append({"unit": unit, "role": role, "lines": lines, "cells": cells, "col": c, "row0": head + (2 if second else 1), "head": [h for h in (units[c].strip(), names[c].strip() if second and c < len(names) else "") if h]})
    return roles


BULLET = re.compile(r"^\s*[-•*]\s*")


def parse_stores(text: str) -> list[dict]:
    """A Stores tab: a unit row ('Stores', 'No. 18 Squadron'), the vehicle row below it, then '20x L68 Green Smoke Grenade'
    lines. Columns without a vehicle are notes and the changelog. A line without a count starts a group ('81mm (Smoke)')."""
    rows = list(csv.reader(io.StringIO(text)))
    head = next((i for i, r in enumerate(rows) if any(c.strip() for c in r)), None)
    if head is None or head + 1 >= len(rows):
        return []
    units, vehicles = rows[head], rows[head + 1]
    cols = [c for c, v in enumerate(vehicles) if v.strip()]
    out = []
    for c in cols:
        unit = ""
        for d in (0, 1, -1, 2, -2):
            k = c + d
            if 0 <= k < len(units) and units[k].strip() and (d == 0 or k not in cols):
                unit = units[k]
                break
        lines, cells, group = [], [], ""
        for r in rows[head + 2:]:
            cell = r[c] if c < len(r) else ""
            raw = BULLET.sub("", cell)
            cells.append(raw_cell(cell))
            if not raw.strip():
                continue
            if not QTY.match(raw) and not BULLET.match(cell):
                group = " ".join(raw.split())
                continue
            qty, t = split_line(raw)
            if t and not NOT_ITEM.search(t):
                lines.append({"qty": qty, "text": t, "ci": len(cells) - 1, **({"group": group} if group else {})})
        if lines:
            while cells and not cells[-1]:
                cells.pop()
            out.append({"unit": " ".join(unit.split()), "role": " ".join(vehicles[c].split()), "lines": lines, "cells": cells, "col": c, "row0": head + 2,
                        "head": [h for h in (" ".join(unit.split()), " ".join(vehicles[c].split())) if h]})
    return out


def words(s: str) -> set[str]:
    """All words, the ones in brackets too ('UAV Bag (AR-2) [NATO]'), plural s dropped."""
    return {w[:-1] if len(w) > 3 and w.endswith("s") and not w.endswith("ss") else w for w in re.sub(r"[^a-z0-9]+", " ", s.lower()).split()}


def one_class(ln: dict, cat: dict) -> dict:
    """Stores leave nothing to choose: the class whose name fits the words of the line best, the rule's order on a tie.
    A 'Choose:' line, a family like the vehicle identifiers, or a tie between exact names is left to Setup, Arsenal matching."""
    opts = ln.get("opts", [])
    any_of = ln.pop("any", False)
    if len(opts) < 2:
        return ln
    want = words(ln["text"])
    def score(c):
        have = words(cat["by"].get(c.lower(), {}).get("n", c))
        return len(want & have) / len(want | have) if want | have else 0
    ranked = opts if any_of else sorted(opts, key=lambda c: -score(c))
    if any_of:
        # a vehicle identifier: every vehicle has its own, and it changes from night to night (Stores page, per night)
        return {**ln, "opts": [], "alts": ranked, "ident": True}
    if re.match(r"\s*choose\s*:|.*\s+or\s+", ln["text"], re.I) or (ln.get("how") == "name" and score(ranked[0]) == score(ranked[1])):
        ln["unsure"] = True
    return {**ln, "opts": ranked[:1], "alts": ranked[1:]}


def build_stores(text: str) -> dict:
    cat = catalog()
    vehicles = parse_stores(text)
    used: set[str] = set()
    for v in vehicles:
        v["lines"] = [one_class(ln, cat) for ln in expand(v["lines"])]
        for ln in v["lines"]:
            used |= {c.lower() for c in ln["opts"] + ln.get("alts", [])}
    items = {c: item_view(cat["by"][c], set()) for c in used if c in cat["by"]}
    return {"vehicles": vehicles, "items": {v["c"]: v for v in items.values()}, "built": int(cat["built"] or 0)}


VEHICLES = ALLOWED.with_name("vehicles.json")
_veh: dict = {"mtime": None}


COLOUR = re.compile(r"\s*\((?:W|D|WD|Wd|Green|Sand|Desert|Woodland)\)\s*$")


def fam_of(c: str, n: str) -> str:
    """A vehicle's family: its display name without the colour ('Husky HMG (W)' -> 'Husky HMG'); without a name the class
    without its colour suffix."""
    if n and n != c:
        return COLOUR.sub("", n).strip()
    return re.sub(r"_(?:WD|Wd|W|D|Dd|Green|Sand)(?:_[A-Z])?$", "", c)


def spawn_families() -> dict:
    """Our vehicles by family: the 4IB mod's and whatever the missions' spawner (VVS) lists.
    fams: {family: {"classes": [...], "missions": {mission: {"c", "n"}}}} (missions: the spawner of that mission has it)."""
    m = (VEHICLES.stat().st_mtime if VEHICLES.exists() else None, allowed()["mtime"])
    if m != _veh["mtime"]:
        names = json.loads(VEHICLES.read_text()) if m[0] else {}
        vvs = json.loads(ALLOWED.read_text()).get("vvs", {}) if ALLOWED.exists() else {}
        fams: dict = {}
        for c, e in names.items():
            if c.lower().startswith(("4ib_", "rksla3_foxhound_4ib")):
                fams.setdefault(fam_of(c, e["n"]), {"classes": [], "missions": {}})["classes"].append(c)
        for mission, classes in vvs.items():
            for c in classes:
                n = names.get(c, {}).get("n") or c
                f = fams.setdefault(fam_of(c, n), {"classes": [], "missions": {}})
                if c not in f["classes"]:
                    f["classes"].append(c)
                f["missions"].setdefault(mission, {"c": c, "n": n, "known": c in names})
        _veh.update(mtime=m, fams=dict(sorted(fams.items(), key=lambda x: x[0].lower())), missions=list(vvs), names=names)
    return _veh


# words of the vehicle list ('Coyote', 'FSG GMG LOGI') as the mod names its vehicles
VEH_WORDS = {"pax": "passenger", "logistics": "logi", "gmg": "gmg mk 19", "hmg": "hmg m2", "foxhound": "foxhound rksla3"}


def resolve_family(vehicle: str, typ: str, fams: dict) -> str | None:
    """The family a line of the vehicle list means: 'Coyote' + 'PAX HMG' -> 'Coyote Passenger HMG'.
    Every word of the family has to fit; most fitting words win, then a family the spawner has, then the shorter name."""
    t = f"{vehicle} {'' if typ.strip().upper() in ('N/A', 'NA', '-') else typ}".lower()
    want = set()
    for w in re.findall(r"[a-z0-9]+", t):
        want |= set(VEH_WORDS.get(w, w).split()) | {w}
    veh = vehicle.lower().split()[0] if vehicle.strip() else ""
    best = None
    for fam, f in fams.items():
        have = {w for w in re.findall(r"[a-z0-9]+", fam.lower()) if w not in ("4ib",)}
        if not veh or veh not in have or not have <= want | {"m2", "icv"} - set():
            continue
        hit = len(have & want)
        key = (hit, bool(f["missions"]), -len(have))
        if best is None or key > best[0]:
            best = (key, fam)
    return best[1] if best else None


def parse_vehicle_doc(text: str) -> list[dict]:
    """The 4IB vehicle list (a Google Doc as text): per company a table Callsign, Position, Vehicle, Type."""
    rows, coy, cells = [], "", None
    def flush():
        if cells:
            for k in range(0, len(cells) - 3, 4):
                cs, pos, veh, typ = cells[k:k + 4]
                if pos:
                    rows.append({"coy": coy, "cs": cs, "pos": pos, "vehicle": veh, "type": typ})
    for raw in text.replace("\ufeff", "").splitlines():
        line = " ".join(raw.split())
        m = re.match(r"^([A-Z](?:\s*/\s*[A-Z])*)\s+Company$", line, re.I)
        if m and not raw.startswith("\t"):
            flush()
            coy, cells = m.group(1).replace(" ", "") + " Coy", None
            continue
        if line.lower() == "callsign":
            cells = []
            continue
        if cells is None:
            continue
        cells.append(line)
        if len(cells) == 3 and cells == ["Position", "Vehicle", "Type"]:
            cells = []
    flush()
    return rows


# a stores column and a position of the vehicle list: the words they share ('Platoon Sgt' ~ '7 Platoon Sgt')
POS_WORDS = {"sergeant": "sgt", "cqms": "cqsm", "csm": "csm", "mechanised": "section", "medical": "med", "ambulance": "med",
             "mortar": "mortar", "guns": "fsg"}


def match_position(text: str, positions: list[str]) -> str | None:
    def ws(x):
        out = set()
        for w in re.findall(r"[a-z0-9]+", x.lower()):
            out |= {w, POS_WORDS.get(w, w)}
        if "company sergeant major" in x.lower():
            out.add("csm")
        if re.search(r"\bsection\b|mechanised", x, re.I):
            out.add("commanders")
        return out - {"stores", "vehicle", "no", "squadron", "the", "of", "company", "major", "1", "2", "3", "7"}
    want = ws(text)
    best, score = None, 0.0
    for p in positions:
        have = ws(p)
        if not have:
            continue
        sc = len(want & have) / len(have)
        if sc > score or (sc == score and best and len(have) > len(ws(best))):
            best, score = p, sc
    return best if score >= 0.99 else None


def item_view(e: dict, wanted: set[str]) -> dict:
    """What the page needs of a class; a weapon's magazines and attachments only as far as the loadout uses them."""
    v = {k: e[k] for k in ("c", "n", "s", "m", "load", "ammo") if k in e}
    if e["s"] in ("primary", "handgun", "launcher"):
        for k in ("mags", "ugl"):
            if e.get(k):
                v[k] = [m for m in e[k] if m.lower() in wanted]
        for k in ("muz", "opt", "ptr", "bip"):
            if e.get(k):
                v[k] = [a for a in e[k] if a in wanted]
    return v


_vw: dict = {}


def vehicle_words() -> set[str]:
    """First words of every vehicle's display name ('Jackal 2 HMG Woodland' -> 'jackal')."""
    if not VEHICLES.exists():
        return set()
    m = VEHICLES.stat().st_mtime
    if _vw.get("mtime") != m:
        names = json.loads(VEHICLES.read_text())
        _vw.update(mtime=m, words={e["n"].split()[0].lower() for e in names.values() if (e.get("n") or "").strip()})
    return _vw["words"]


def role_wears(role: dict, cat: dict) -> bool:
    """Whether a column gives a person something to wear or shoot (a vehicle's load does not)."""
    by = cat["by"]
    return any(ln["opts"] and ln["opts"][0].lower() in by and by[ln["opts"][0].lower()]["s"] in ("uniform", "vest", "headgear", "primary")
               for ln in role["lines"])


def build(text: str) -> dict:
    cat = catalog()
    roles = parse_cefo(text)
    for role in roles:
        role["lines"] = expand(role["lines"])
    # a vehicle's load in a CEFO tab (SCOTS DG 'Jackal') is no player role: named like a vehicle, nothing to wear or shoot
    vwords = vehicle_words()
    roles = [r for r in roles if not (r["role"].split() and r["role"].split()[0].lower() in vwords and not role_wears(r, cat))]
    used: set[str] = set()
    for role in roles:
        for ln in role["lines"]:
            used |= {c.lower() for c in ln["opts"]}
    for role in roles:
        # "Uniform/Vest/Backpack can be chosen from available Arsenal items": a column without one gets a free pick
        have = {cat["by"][ln["opts"][0].lower()]["s"] for ln in role["lines"] if ln["opts"] and ln["opts"][0].lower() in cat["by"]}
        if "uniform" not in have:
            opts = [c for c in FREE_UNIFORM.get(next((k for k in FREE_UNIFORM if k in role["unit"]), ""), FREE_UNIFORM[""]) if c.lower() in cat["by"]]
            role["lines"].insert(0, {"qty": 1, "text": "Uniform (free choice, not set in the CEFO)", "opts": opts, "how": "free"})
            used |= {c.lower() for c in opts}
    notes = parse_notes(text)
    info = resolve_info(notes["info"])
    lists = arsenal_lists()
    for x in info:
        used |= {c.lower() for c in x.get("pick", []) + x.get("if", []) + x.get("from", []) + [c for c, _ in x.get("items", [])] + ([x["to"]] if x.get("to") else [])}
    used |= {e["c"].lower() for k in ("helmets", "berets") for e in lists[k]} | {e["c"].lower() for es in lists["free"].values() for e in es}
    items = {c: item_view(cat["by"][c], used) for c in used if c in cat["by"]}
    return {"roles": roles, "items": {v["c"]: v for v in items.values()}, "built": int(cat["built"] or 0),
            "info": info, "changelog": notes["changelog"], **lists}


def search(slot: str, q: str, limit: int = 40) -> list[dict]:
    cat = catalog()
    words = [w for w in re.split(r"\s+", q.lower()) if w]
    out = []
    for e in cat["items"]:
        if slot and e["s"] != slot:
            continue
        hay = (e["n"] + " " + e["c"]).lower()
        if all(w in hay for w in words):
            out.append(item_view(e, set()))
            if len(out) >= limit:
                break
    return out

# ---------- the notes next to the columns: IMPORTANT INFORMATION and the CHANGELOG ----------
_info: dict = {"mtime": None, "list": []}


def info_rules() -> list:
    m = INFO.stat().st_mtime if INFO.exists() else None
    if m != _info["mtime"]:
        rs = json.loads(INFO.read_text())["rules"] if m else []
        for r in rs:
            r["rx"] = re.compile(r["match"], re.I)
        _info.update(mtime=m, list=rs)
    return _info["list"]


DATE = re.compile(r"^\s*(\d{1,2})/(\d{1,2})/(\d{4})\s*$")


def parse_notes(text: str) -> dict:
    """The block under 'IMPORTANT INFORMATION' (one '- ...' per row) and the CHANGELOG (date | text), wherever they sit."""
    rows = list(csv.reader(io.StringIO(text)))
    info, log = [], []
    for i, r in enumerate(rows):
        for j, c in enumerate(r):
            head = c.strip().upper()
            if head == "IMPORTANT INFORMATION":
                blank = 0
                for r2 in rows[i + 1:]:
                    v = " ".join(r2[j].split()) if j < len(r2) else ""
                    if not v:
                        blank += 1
                        if blank > 2:
                            break
                        continue
                    if v.upper() == "CHANGELOG":
                        break
                    blank = 0
                    info.append(re.sub(r"^[-•*]\s*", "", v))
            elif head == "CHANGELOG":
                for r2 in rows[i + 1:]:
                    d = DATE.match(r2[j]) if j < len(r2) else None
                    t = r2[j + 1].strip() if j + 1 < len(r2) else ""
                    if d and t:
                        log.append({"date": f"{d.group(3)}-{int(d.group(2)):02d}-{int(d.group(1)):02d}", "text": t})
    log.sort(key=lambda x: x["date"])
    return {"info": info, "changelog": log}


def resolve_info(lines: list[str]) -> list[dict]:
    """Each information line with what it means for the loadout (cefo-info.json); a line no rule knows stays text only."""
    by = catalog()["by"]
    real = lambda c: by[c.lower()]["c"] if c.lower() in by else None  # noqa: E731
    out = []
    for t in lines:
        r = next((r for r in info_rules() if r["rx"].search(t)), None)
        if not r:
            out.append({"text": t})
            continue
        x = {"text": t, "id": r["id"], "kind": r["kind"]}
        for k in ("label", "ask", "roles", "slots"):
            if r.get(k):
                x[k] = r[k]
        if r.get("items"):
            x["items"] = [[real(c), n] for c, n in r["items"] if real(c)]
        if r.get("pick"):
            x["pick"] = [real(c) for c in r["pick"] if real(c)]
        if r.get("if"):
            x["if"] = [real(c) for c in r["if"] if real(c)]
        if r.get("from"):
            x["from"] = [real(c) for c in r["from"] if real(c)]
            x["to"] = real(r["to"])
        if r["kind"] == "weight":
            x["kg"] = [int(n) for n in re.findall(r"(\d+)\s*kg", t, re.I)]
        out.append(x)
    return out


def arsenal_lists() -> dict:
    """What the step by step offers beyond the CEFO's own words: personal helmets (4IB mod), berets, and the missions'
    uniforms, vests and backpacks. 'ok': named in the missions' loadouts.sqf (only used to sort, that list is older than the mods)."""
    cat, al = catalog(), allowed()
    ok = lambda c: c.lower() in al["set"] or not al["set"]  # noqa: E731
    v = lambda e: {"c": e["c"], "n": e["n"], "ok": ok(e["c"])}  # noqa: E731
    helmets = sorted((v(e) for e in cat["items"] if e["s"] == "headgear" and re.match(r"^4IB_(?!Beret|pilotHelmet)", e["c"], re.I)),
                     key=lambda x: (not x["ok"], x["n"].lower()))
    berets = [v(e) for e in cat["items"] if e["s"] == "headgear" and re.match(r"^4IB_Beret", e["c"], re.I)]
    # the mod repo is newer than the missions' loadouts.sqf (it still names old BZD/Virtus classes): what the list names
    # and our mods still have, plus our mods' current uniforms and Virtus vests
    CURRENT = {"uniform": r"^(BZD_UBAC|Flight_Suit_)", "vest": r"^(BZD_Virtus_|mpx_virtus|mpx_webbing)", "backpack": r"^$"}
    free = {}
    for slot, group in (("uniform", "Uniforms"), ("vest", "Vests"), ("backpack", "Backpacks")):
        got = [cat["by"][c.lower()] for c in al["cats"].get(group, []) if c.lower() in cat["by"] and cat["by"][c.lower()]["s"] == slot]
        got += [e for e in cat["items"] if e["s"] == slot and re.match(CURRENT[slot], e["c"], re.I) and e not in got]
        free[slot] = [v(e) for e in got]
    return {"helmets": helmets, "berets": berets, "free": free, "missions": al.get("missions", [])}
