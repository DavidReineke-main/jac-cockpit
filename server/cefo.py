"""CEFO loadouts: the JAC & 3 MED CEFO tab read line by line and matched to Arma classes.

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
CEFO_SHEET = "1DJ6_yLhpiLsliXvL1CsOXrYGPb3H5IaOqrPt-C05RAE"
CEFO_GID = "1293904544"  # JAC & 3 MED CEFO; the Stores tabs are left out on purpose
TAB_NAME = re.compile(r"JAC.*CEFO", re.I)

# offered when a CEFO column names no uniform, by unit
FREE_UNIFORM = {
    "No. 18": ["BZD_UBAC_RAF", "BZD_UBAC_Rolled_RAF", "mpx_mtp_raf_uniform", "UK3CB_BAF_U_CombatUniform_MTP"],
    "No. 662": ["BZD_UBAC_AAC", "BZD_UBAC_Rolled_AAC", "UK3CB_BAF_U_CombatUniform_MTP"],
    "ALIC": ["BZD_UBAC_RAFR", "BZD_UBAC_Rolled_RAFR", "BZD_UBAC_RAFR_JTAC", "BZD_UBAC_RAFR_FAC"],
    "Medical": ["BZD_UBAC_RAMS", "BZD_UBAC_Rolled_RAMS", "mpx_mtp_ramc_uniform"],
    "": ["UK3CB_BAF_U_CombatUniform_MTP"],
}
_cat: dict = {"mtime": None}
_rules: dict = {"mtime": None}


def catalog() -> dict:
    m = CATALOG.stat().st_mtime if CATALOG.exists() else None
    if m != _cat["mtime"]:
        items = json.loads(CATALOG.read_text())["items"] if m else []
        by = {}
        for e in items:
            by.setdefault(e["c"].lower(), e)
        names: dict[str, list] = {}
        for e in items:
            names.setdefault(norm(e["n"]), []).append(e)
        _cat.update(mtime=m, items=items, by=by, names=names)
    return _cat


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


def norm(s: str) -> str:
    s = re.sub(r"\[[^\]]*\]|\([^)]*\)", " ", s.lower())
    s = re.sub(r"[^a-z0-9]+", " ", s)
    return " ".join(w[:-1] if len(w) > 3 and w.endswith("s") and not w.endswith("ss") else w for w in s.split())


QTY = re.compile(r"^\s*(\d+)\s*x\s*", re.I)


def split_line(raw: str) -> tuple[int, str]:
    raw = " ".join(raw.split())
    m = QTY.match(raw)
    return (int(m.group(1)), raw[m.end():].strip()) if m else (1, raw.strip())


def guess(text: str) -> list[str]:
    """Classes for a line no rule covers: exact display name first, then word overlap."""
    cat = catalog()
    parts = [p for p in re.split(r"\s+or\s+|\s*/\s*", text, flags=re.I) if p.strip()]
    out: list[str] = []
    for p in parts:
        n = norm(p)
        hits = cat["names"].get(n, [])
        if not hits and n:
            words = set(n.split())
            scored = []
            for k, es in cat["names"].items():
                kw = set(k.split())
                common = len(words & kw)
                if common and common >= max(1, len(words) - 1):
                    scored.append((common / len(words | kw), es))
            scored.sort(key=lambda x: -x[0])
            hits = [e for _, es in scored[:4] for e in es]
        out += [e["c"] for e in hits[:6]]
    return list(dict.fromkeys(out))


def resolve(text: str) -> dict:
    cat = catalog()
    for r in rules():
        if r["rx"].search(text):
            opts = [c for c in r["pick"] if c.lower() in cat["by"]]
            if r.get("like"):
                opts += [e["c"] for e in cat["items"] if e["s"] == r["like"]["slot"] and r["like_rx"].search(e["c"]) and e["c"] not in opts]
            out = {"opts": [cat["by"][c.lower()]["c"] for c in opts], "how": "rule"}
            if r.get("personal"):
                out["personal"] = True
            if r.get("note"):
                out["note"] = r["note"]
            missing = [c for c in r["pick"] if c.lower() not in cat["by"]]
            if missing:
                out["missing"] = missing
            return out
    g = guess(text)
    return {"opts": g, "how": "guess" if g else "none"}


def parse_cefo(text: str) -> list[dict]:
    rows = list(csv.reader(io.StringIO(text)))
    head = next((i for i, r in enumerate(rows) if sum(bool(re.search(r"squadron|regiment|company|troop|platoon|battery", c, re.I)) for c in r) >= 2), None)
    if head is None or head + 1 >= len(rows):
        return []
    units, names = rows[head], rows[head + 1]
    roles = []
    for c, unit in enumerate(units):
        role = names[c].strip() if c < len(names) else ""
        if not unit.strip() or not role:
            continue
        lines = []
        for r in rows[head + 2:]:
            if c < len(r) and r[c].strip():
                qty, t = split_line(r[c])
                lines.append({"qty": qty, "text": t})
        roles.append({"unit": unit.strip(), "role": role, "lines": lines})
    return roles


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


def build(text: str) -> dict:
    cat = catalog()
    roles = parse_cefo(text)
    used: set[str] = set()
    for role in roles:
        for ln in role["lines"]:
            ln.update(resolve(ln["text"]))
            used |= {c.lower() for c in ln["opts"]}
    for role in roles:
        # "Uniform/Vest/Backpack can be chosen from available Arsenal items": a column without one gets a free pick
        have = {cat["by"][ln["opts"][0].lower()]["s"] for ln in role["lines"] if ln["opts"] and ln["opts"][0].lower() in cat["by"]}
        if "uniform" not in have:
            opts = [c for c in FREE_UNIFORM.get(next((k for k in FREE_UNIFORM if k in role["unit"]), ""), FREE_UNIFORM[""]) if c.lower() in cat["by"]]
            role["lines"].insert(0, {"qty": 1, "text": "Uniform (free choice, not set in the CEFO)", "opts": opts, "how": "free"})
            used |= {c.lower() for c in opts}
    items = {c: item_view(cat["by"][c], used) for c in used if c in cat["by"]}
    return {"roles": roles, "items": {v["c"]: v for v in items.values()}, "built": int(cat["mtime"] or 0)}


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
