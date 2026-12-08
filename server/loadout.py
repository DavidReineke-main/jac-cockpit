"""ACE arsenal exports, vehicle contents and what changed between two of them.

An ACE arsenal export is the getUnitLoadout array as text, newer ACE versions wrap it as [loadout, extended].
Vehicle stores are a list of (class, count), pasted as an RLC preset, "class, count" lines or "2x class" lines.
"""
from __future__ import annotations

import json
import re

from .sheet import LINE, choose_options, label_key


class BadInput(ValueError):
    pass


# ---------- ACE arsenal export ----------
def parse_export(text: str) -> tuple[list, object]:
    """Returns (loadout, raw) where raw is the parsed export as given (kept for copying back)."""
    t = (text or "").strip()
    if not t:
        raise BadInput("Paste the ACE arsenal export (ACE Arsenal › Export).")
    try:
        a = json.loads(t)
    except json.JSONDecodeError:
        try:  # SQF escapes a quote inside a string by doubling it
            a = json.loads(re.sub(r'(?<=[^\[,])""(?=[^\],])', r'\\"', t))
        except json.JSONDecodeError:
            raise BadInput("That is not an ACE arsenal export. In the arsenal press Export, then paste here.")
    lo = a[0] if isinstance(a, list) and len(a) == 2 and isinstance(a[0], list) and len(a[0]) >= 10 else a
    if not isinstance(lo, list) or len(lo) < 10:
        raise BadInput("That is not an ACE arsenal export (expected the loadout array with 10 entries).")
    return lo, a


def items_of(lo: list) -> list[dict]:
    """Every class in the loadout with its count and kind (weapon, magazine, backpack, item), in arsenal order."""
    out: list[dict] = []
    idx: dict[str, int] = {}

    def add(c, n, kind):
        if not c or not isinstance(c, str):
            return
        k = c.lower()
        if k in idx:
            out[idx[k]]["n"] += n
        else:
            idx[k] = len(out)
            out.append({"c": c, "n": n, "kind": kind})

    def weapon(w, n):
        if not isinstance(w, list) or not w or not w[0]:
            return
        add(w[0], n, "weapon")
        for x in (w[1], w[2], w[3], w[6] if len(w) > 6 else ""):
            add(x, n, "item")
        for m in (w[4], w[5]):
            if isinstance(m, list) and m and m[0]:
                add(m[0], n, "magazine")

    for i in (0, 1, 2):
        weapon(lo[i], 1)
    for i in (3, 4, 5):
        box = lo[i]
        if not isinstance(box, list) or not box or not box[0]:
            continue
        add(box[0], 1, "backpack" if i == 5 else "item")
        for e in box[1] if len(box) > 1 and isinstance(box[1], list) else []:
            if not isinstance(e, list) or not e:
                continue
            num = lambda v: isinstance(v, (int, float)) and not isinstance(v, bool)
            n = int(e[1]) if len(e) > 1 and num(e[1]) else 1
            if isinstance(e[0], list):
                weapon(e[0], n)
            elif any(isinstance(v, bool) for v in e[1:]):  # a backpack inside a container: [class, true] or [class, n, true]
                add(e[0], n, "backpack")
            elif len(e) >= 3:  # [magazine, count, rounds]
                add(e[0], n, "magazine")
            else:
                add(e[0], n, "item")
    add(lo[6], 1, "item")
    add(lo[7], 1, "item")
    weapon(lo[8], 1)
    for x in lo[9] if isinstance(lo[9], list) else []:
        add(x, 1, "item")
    return out


# ---------- vehicle stores ----------
def parse_stores(text: str) -> list[dict]:
    """RLC preset ('RLC-presets!^name!class!n!…' or 'class!n!…'), an ACE export (its containers), or one item per line."""
    t = (text or "").strip()
    if not t:
        raise BadInput("Paste the vehicle's contents: an RLC preset, an ACE export or one 'class, count' per line.")
    if t.startswith("["):
        return [x for x in items_of(parse_export(t)[0])]
    out: list[dict] = []
    idx: dict[str, int] = {}

    def add(c, n):
        c = c.strip().strip('"').strip()
        if not c or n <= 0:
            return
        k = c.lower()
        if k in idx:
            out[idx[k]]["n"] += n
        else:
            idx[k] = len(out)
            out.append({"c": c, "n": n, "kind": "cargo"})

    if "!" in t:
        parts = [p for p in t.split("!") if p != ""]
        if parts and parts[0].lower().startswith("rlc-presets"):
            parts = parts[1:]
        if sum(1 for p in parts if p.startswith("^")) > 1:
            raise BadInput("That RLC export holds several presets. Paste one vehicle's preset (from ^name to the next ^).")
        parts = [p for p in parts if not p.startswith("^")]
        if len(parts) % 2:
            raise BadInput("An RLC preset alternates class and amount; the count of parts is odd.")
        for c, n in zip(parts[0::2], parts[1::2]):
            if not n.strip().isdigit():
                raise BadInput(f"'{n}' after {c} is not an amount.")
            add(c, int(n))
        return out
    for ln in t.splitlines():
        ln = ln.strip()
        if not ln or ln.startswith("#"):
            continue
        m = LINE.match(ln) or re.match(r"^(.+?)\s*[,;\t:]\s*(\d+)\s*$", ln)
        if not m:
            add(ln, 1)
        elif LINE.match(ln):
            add(m.group(2), int(m.group(1)))
        else:
            add(m.group(1), int(m.group(2)))
    return out


# ---------- labels and lines ----------
def lines_from(items: list[dict], label_of, current: list[dict]) -> list[dict]:
    """The slot's lines ('2x <label>') from its items, in the order the sheet column has them now, new ones at the end.
    A label that is an option of a 'Choose:' line in the column keeps that line."""
    choose: dict[str, str] = {}
    pos: dict[str, int] = {}
    for i, ln in enumerate(current):
        k = label_key(ln["label"])
        if k and k not in pos:
            pos[k] = i
        for o in choose_options(ln["label"]):
            choose.setdefault(label_key(o), ln["label"])
    by: dict[str, dict] = {}
    order: list[str] = []
    for it in items:
        lab = label_of(it["c"])
        lab = choose.get(label_key(lab), lab)
        k = label_key(lab)
        if k not in by:
            by[k] = {"label": lab, "qty": 0, "classes": []}
            order.append(k)
        by[k]["qty"] += it["n"]
        by[k]["classes"].append(it["c"])
    seen = {k: i for i, k in enumerate(order)}
    order.sort(key=lambda k: pos.get(k, 10_000 + seen[k]))
    return [by[k] for k in order]


def diff_lines(old: list[dict], new: list[dict]) -> list[dict]:
    """add / chg / del between two line lists (label + qty)."""
    om = {label_key(x["label"]): x for x in old if x.get("label")}
    nm = {label_key(x["label"]): x for x in new if x.get("label")}
    out = []
    for k, x in nm.items():
        y = om.get(k)
        if not y:
            out.append({"kind": "add", "label": x["label"], "qty": x.get("qty")})
        elif (y.get("qty") or 1) != (x.get("qty") or 1):
            out.append({"kind": "chg", "label": x["label"], "qty": x.get("qty"), "was": y.get("qty")})
    for k, y in om.items():
        if k not in nm:
            out.append({"kind": "del", "label": y["label"], "qty": y.get("qty")})
    return out


def diff_items(old: list[dict], new: list[dict]) -> list[dict]:
    """add / chg / del between two item lists (class + count)."""
    om = {x["c"].lower(): x for x in old}
    nm = {x["c"].lower(): x for x in new}
    out = []
    for k, x in nm.items():
        y = om.get(k)
        if not y:
            out.append({"kind": "add", "c": x["c"], "n": x["n"]})
        elif y["n"] != x["n"]:
            out.append({"kind": "chg", "c": x["c"], "n": x["n"], "was": y["n"]})
    for k, y in om.items():
        if k not in nm:
            out.append({"kind": "del", "c": y["c"], "n": y["n"]})
    return out


def line_text(ln: dict) -> str:
    return f"{ln['qty']}x {ln['label']}" if ln.get("qty") else ln["label"]


# ---------- output ----------
def sqf_str(s: str) -> str:
    return '"' + str(s).replace('"', '""') + '"'


# adds a class to a container with the right cargo command, decided in game from the config
SQF_ADD = """private _cefoAdd = {
    params ["_box", "_c", "_n"];
    call {
        if (isClass (configFile >> "CfgMagazines" >> _c)) exitWith {_box addMagazineCargoGlobal [_c, _n]};
        if (isClass (configFile >> "CfgVehicles" >> _c)) exitWith {_box addBackpackCargoGlobal [_c, _n]};
        if (getNumber (configFile >> "CfgWeapons" >> _c >> "type") in [1, 2, 4, 4096]) exitWith {_box addWeaponCargoGlobal [_c, _n]};
        _box addItemCargoGlobal [_c, _n];
    };
};"""


def stores_sqf(title: str, items: list[dict], empty_first: bool = True) -> str:
    lines = ['private _v = if (!isNil "_this" && {_this isEqualType []} && {count _this > 1} && {!isNull (_this select 1)}) then {_this select 1} else {cursorObject};',
             'if (isNull _v) exitWith {hint "Look at the vehicle"};', SQF_ADD]
    if empty_first:
        lines.append("clearItemCargoGlobal _v; clearMagazineCargoGlobal _v; clearWeaponCargoGlobal _v; clearBackpackCargoGlobal _v;")
    lines.append("{ [_v, _x select 0, _x select 1] call _cefoAdd } forEach [" + ", ".join(f"[{sqf_str(i['c'])}, {int(i['n'])}]" for i in items) + "];")
    lines.append(f"hint {sqf_str('Stores loaded: ' + title)};")
    return "\n".join(lines)


def rlc_name(*parts: str) -> str:
    return re.sub(r"\s+", " ", " - ".join(p for p in parts if p).replace("!", "").replace("^", "")).strip()


def rlc_presets(presets: list[tuple[str, list[dict]]]) -> str:
    """Ratworks RLC import: 'RLC-presets!^name!class!amount!…' (the import replaces all presets of the player)."""
    out, names = ["RLC-presets"], set()
    for name, items in presets:
        nm, k = name, 2
        while nm in names:
            nm, k = f"{name} {k}", k + 1
        names.add(nm)
        out.append("^" + nm)
        for i in items:
            if not re.search(r"[!^]", i["c"]):
                out += [i["c"], str(int(i["n"]))]
    return "!".join(out)
