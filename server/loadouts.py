"""CEFO loadouts and vehicle stores: a tab of the CEFO spreadsheet matched against the arsenal (cefo.py), with the fixes
and settings made in Setup applied for everyone."""
from __future__ import annotations

import asyncio
import hashlib
import re
import time

import httpx
from fastapi import HTTPException

from . import cefo as matcher
from . import config, db, sheets
from .sheets import http, register, sheet_csv, source
from .vehicles import column, night_coys, night_setting, spawn_answer

KINDS = ("cefo", "stores")
WEAR_SLOTS = ("helmet", "uniform", "vest", "backpack", "beret", "rank")


# ---------- the CEFO spreadsheet and its tabs ----------
_tabs: dict = {"sid": None, "at": 0.0, "tabs": []}


def cefo_sid() -> str:
    """The spreadsheet behind the CEFO link in Setup, else the known one."""
    url = db.latest_setting("cefo") or ""
    m = re.search(r"/d/([A-Za-z0-9_-]{20,})", url if isinstance(url, str) else "")
    return m.group(1) if m else matcher.CEFO_SHEET


def _tab_name(raw: str) -> str:
    name = raw.replace("\\/", "/")
    try:
        name = name.encode().decode("unicode_escape").encode("latin-1").decode("utf-8")
    except UnicodeError:
        name = name.encode().decode("unicode_escape")
    return " ".join(name.split())


async def cefo_tabs() -> tuple[str, list[dict]]:
    """The spreadsheet's tabs (name, gid) from its htmlview page, cached for 10 minutes."""
    sid = cefo_sid()
    if _tabs["sid"] != sid or time.time() - _tabs["at"] > 600:
        tabs = []
        try:
            h = (await http().get(f"https://docs.google.com/spreadsheets/d/{sid}/htmlview")).text
            tabs = [{"gid": g, "name": _tab_name(name)} for name, g in re.findall(r'\{name: "([^"]+)", pageUrl: "[^"]*gid=(\d+)', h)]
        except httpx.HTTPError:
            pass
        if tabs or _tabs["sid"] != sid:
            _tabs.update(sid=sid, at=time.time(), tabs=tabs)
    return sid, _tabs["tabs"]


async def cefo_source(kind: str, tab: str) -> tuple[str, dict, list[dict]]:
    """Sheet key, chosen tab and all tabs of a kind: 'cefo' (names with CEFO) or 'stores' (names with STORES).
    The default is the JAC & 3 MED tab of that kind; without a tab list only the known JAC tabs work."""
    sid, tabs = await cefo_tabs()
    rx = matcher.TAB_KIND[kind]
    mine = [t for t in tabs if rx.search(t["name"]) and not matcher.TAB_SKIP.search(t["name"])]
    if not mine and sid == matcher.CEFO_SHEET:
        mine = [{"gid": matcher.DEFAULT_GID[kind], "name": matcher.DEFAULT_NAME[kind]}]
    if not mine:
        raise HTTPException(502, "Could not read the CEFO tabs")
    default = next((t for t in mine if matcher.TAB_NAME.search(t["name"])), mine[0])
    if tab and not any(t["gid"] == tab for t in mine):
        raise HTTPException(404, "No such tab")
    pick = next(t for t in mine if t["gid"] == tab) if tab else default
    key = f"cefo:{pick['gid']}"
    register(key, sid, pick["gid"])
    return key, {**pick, "default": pick is default}, mine


# ---------- one tab, matched ----------
_built: dict = {}


def _inputs_stamp(text: str) -> tuple:
    """Everything a built tab depends on: the sheet's text and the arsenal files."""
    mtime = lambda p: p.stat().st_mtime if p.exists() else 0  # noqa: E731
    return (hashlib.sha1(text.encode()).hexdigest(), mtime(matcher.CATALOG), matcher.ALIASES.stat().st_mtime,
            matcher.allowed()["mtime"], mtime(matcher.INFO))


async def loadout(kind: str, tab: str = "", fresh: bool = False, fixed: bool = True, night: str = "") -> dict:
    """A CEFO tab (roles) or a stores tab (vehicles), every line matched to arsenal classes."""
    key, pick, tabs = await cefo_source(kind, tab)
    text = await sheet_csv(key, 20 if fresh else config.CACHE_SECONDS)
    stamp = _inputs_stamp(text)
    hit = _built.get((kind, key))
    if not hit or hit[0] != stamp:
        out = matcher.build(text) if kind == "cefo" else matcher.build_stores(text)
        sid, gid = source(key)
        out["sheet"] = f"https://docs.google.com/spreadsheets/d/{sid}/edit#gid={gid}"
        hit = _built[(kind, key)] = (stamp, out)
    out = apply_fixes(hit[1], all_fixes()) if fixed else hit[1]
    extra: dict = {}
    if kind == "cefo":
        # what each unit may wear (Setup): {"helmet": {unit: [classes]}, "uniform": {...}}
        extra["wear"] = {k: db.latest_setting("allowedwear|" + k) or {} for k in WEAR_SLOTS}
        if out.get("helmets"):
            owners = await helmet_owners(out["helmets"])
            extra["helmets"] = [{**h, **owners.get(h["c"], {})} for h in out["helmets"]]
    else:
        out = _with_identifier_lines(out)
        # what is set for this tab, for everyone: per vehicle its identifier, picks and lines left out.
        # One set per tab; the A/B Coy tab has one for A Coy and one for B Coy ('night' is the company asked for)
        cs = night_coys(pick["name"])
        coy = (night if night in cs else cs[0]) if cs else "std"
        extra["night"] = {"date": coy, "coys": cs, **night_setting(pick["gid"], cs, coy)}
        extra["spawn"] = await spawn_answer(pick, out["vehicles"])
    return {**out, "tab": pick, "tabs": tabs, **extra}


def _with_identifier_lines(out: dict) -> dict:
    """Every stores vehicle needs an identifier for its RLC preset: a column without that line in the sheet (the Chinook)
    gets one here, with the identifiers the other columns offer."""
    alts = next((ln.get("alts") for v in out["vehicles"] for ln in v["lines"] if ln.get("ident") and ln.get("alts")), None)
    if not alts:
        return out
    return {**out, "vehicles": [v if any(ln.get("ident") for ln in v["lines"]) else
                                {**v, "lines": v["lines"] + [{"text": "Vehicle identifier", "qty": 1, "opts": [], "alts": alts, "ident": True, "added": True}]}
                                for v in out["vehicles"]]}


async def stores_of(gid: str, cache: dict) -> dict | None:
    """A stores tab ('' = the default), read once per request; None when it cannot be read."""
    if gid not in cache:
        try:
            cache[gid] = await loadout("stores", gid)
        except HTTPException:
            cache[gid] = None
    return cache[gid]


async def warm() -> None:
    """Read the arsenal catalog and the default CEFO and Stores tabs right after a restart, so the first visitor does not wait."""
    try:
        await asyncio.to_thread(matcher.catalog)
        await loadout("cefo")
        await loadout("stores")
    except Exception:  # noqa: BLE001 - warming is best effort
        pass


# ---------- personal helmets ----------
async def helmet_owners(helmets: list[dict]) -> dict:
    """Whose personal 4IB helmet is whose: set in Setup (helmetowner|<class>, '' = nobody), else by the name on the helmet
    ('4IB Griff', '4IB L. Smith') when exactly one person of the ORBAT has that surname (and initial)."""
    try:
        names = sorted({p["name"] for p in await sheets.people() if p.get("name")})
    except HTTPException:
        names = []
    set_ = {k.split("|", 1)[1]: v for k, v in db.latest_by_key("setting", "helmetowner|").items()}
    out = {}
    for h in helmets:
        c = h["c"].lower()
        if c in set_ and set_[c] is not None:
            out[h["c"]] = {"owner": set_[c] or None, "set": True}
            continue
        m = re.match(r"^4IB\s+(?:([A-Z])\.\s*)?([A-Za-z'-]+)$", h["n"].strip())
        if not m:
            continue
        ini, sur = m.group(1), m.group(2).lower()
        hits = [n for n in names if n.split()[-1].lower() == sur and (not ini or n.upper().startswith(ini + "."))]
        if len(hits) == 1:
            out[h["c"]] = {"owner": hits[0]}
    return out


# ---------- arsenal matching: lines the matcher is unsure about, fixed for everyone ----------
def fix_key(text: str) -> str:
    return "cefofix|" + hashlib.sha1(" ".join(text.lower().split()).encode()).hexdigest()[:16]


def all_fixes() -> dict[str, dict]:
    """The fixes in force: classes (opts) or 'not an inventory item' (skip) per line; Undo saves null."""
    out = {}
    for k, v, ts, au in db.history("setting", "cefofix|"):
        if isinstance(v, dict) and (v.get("opts") or v.get("skip")):
            out[k] = {**v, "ts": ts, "by": au}
        else:
            out.pop(k, None)
    return out


def apply_fixes(out: dict, fixes: dict) -> dict:
    """A fixed line takes the classes set in Setup; a fix to 'not an inventory item' leaves it out of scripts."""
    if not fixes:
        return out
    cat = matcher.catalog()["by"]
    items = dict(out.get("items", {}))
    wanted = {c.lower() for c in items} | {c.lower() for f in fixes.values() for c in f.get("opts", [])}

    def fix_lines(lines):
        res = []
        for ln in lines:
            f = fixes.get(fix_key(ln["text"]))
            if f:
                ln = {**ln, "how": "skip" if f.get("skip") else "fixed", "opts": [] if f.get("skip") else list(f["opts"]), "fixed": True}
                for c in ln["opts"]:
                    e = cat.get(c.lower())
                    if e and c not in items:
                        items[c] = matcher.item_view(e, wanted)
            res.append(ln)
        return res

    key = "roles" if "roles" in out else "vehicles"
    return {**out, key: [{**r, "lines": fix_lines(r["lines"])} for r in out.get(key, [])], "items": items}


CHOICE = re.compile(r"^\s*choose\s*:|\s+or\s+|(?<!\bw)\s*/\s*", re.I)


def is_unsure(ln: dict) -> bool:
    """A best-guess rule, a class missing from the arsenal, a match by similar words, or one name with several classes.
    'Choose: A or B' lines are a choice for the player, not a doubt."""
    if ln.get("unsure") or ln.get("missing") or ln.get("how") in ("guess", "none"):
        return True
    return ln.get("how") == "name" and len(ln.get("opts", [])) > 1 and not CHOICE.search(ln["text"])


def is_choice(ln: dict) -> bool:
    """A 'Choose: A or B' line with more than one class: the player picks, unless it is set for everyone in Setup.
    A personal helmet line has its own step on the CEFO page (owners in Setup): nothing to decide here."""
    return len(ln.get("opts", [])) > 1 and bool(CHOICE.search(ln["text"])) and not is_unsure(ln) and not ln.get("personal")


_review: dict = {"at": 0.0, "list": None}


def forget_review() -> None:
    _review["list"] = None


async def review_lines() -> list:
    """Every line of every CEFO and Stores tab the matcher was unsure about, the players' choices, and the ones already fixed."""
    fixes, seen = all_fixes(), {}
    cat = matcher.catalog()["by"]
    for kind in KINDS:
        _, _, tabs = await cefo_source(kind, "")
        for t in tabs:
            try:
                raw = await loadout(kind, t["gid"], fixed=False)
            except HTTPException:
                continue
            for r in raw.get("roles", raw.get("vehicles", [])):
                for ln in r["lines"]:
                    k = fix_key(ln["text"])
                    if ln.get("ident") or not (is_unsure(ln) or is_choice(ln) or k in fixes):
                        continue
                    x = seen.setdefault(k, {"key": k, "text": ln["text"], "how": ln.get("how"), "note": ln.get("note"), "opts": [], "where": [],
                                            "fix": fixes.get(k), "choice": is_choice(ln), "kinds": []})
                    if kind not in x["kinds"]:
                        x["kinds"].append(kind)
                    for c in ln.get("opts", []) + ln.get("alts", []):
                        if c not in [o["c"] for o in x["opts"]]:
                            e = raw["items"].get(c) or cat.get(c.lower()) or {}
                            x["opts"].append({"c": c, "n": e.get("n", c)})
                    w = f"{t['name']}: {r['unit']} / {r['role']}"
                    if w not in x["where"]:
                        x["where"].append(w)
    for f in (x["fix"] for x in seen.values() if x["fix"]):
        f["names"] = {c: (cat.get(c.lower()) or {}).get("n", c) for c in f.get("opts", [])}
    order = {"none": 0, "guess": 1, "name": 2}
    out = sorted(seen.values(), key=lambda x: (bool(x["fix"]), x["choice"], order.get(x["how"], 3), x["text"].lower()))
    _review.update(at=time.time(), list=out)
    return out


async def pending_lines() -> list[dict]:
    """The open lines (not the player's choices), read at most every 10 minutes."""
    if _review["list"] is None or time.time() - _review["at"] > 600:
        await review_lines()
    return [{"key": x["key"], "text": x["text"], "where": x["where"][:3]} for x in _review["list"] if not x["fix"] and not x["choice"]]


def column_items(stores: dict, vk: str) -> list[list]:
    """What the stores sheet puts in a column: each matched line's class (the fix or the matcher's first) and count;
    identifiers and lines that are no inventory item left out."""
    v = column(stores, vk)
    out: dict = {}
    for ln in (v or {}).get("lines", []):
        if ln.get("ident") or ln.get("how") == "skip" or not ln.get("opts"):
            continue
        c = ln["opts"][0]
        out[c] = out.get(c, 0) + int(round(ln.get("qty") or 1))
    return [[c, q] for c, q in out.items()]
