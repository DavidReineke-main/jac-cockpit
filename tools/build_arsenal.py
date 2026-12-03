#!/usr/bin/env python3
"""Build arsenal/catalog.json from the mod repo: every public item the ACE arsenal can hold.

Reads the rapified configs (config.bin) and stringtables straight out of the PBOs, merges the class
trees of all mods, resolves inheritance and writes what the CEFO loadout tool needs per class:
display name, slot, mass, container load, and the magazines and attachments a weapon takes.

Usage: tools/build_arsenal.py [/srv/a3s/repo] [arsenal/catalog.json] [arma3 server dir]
The base game is read first (its classes are the bases of every mod item), then the mods.
Re-run after a mod update.
"""
from __future__ import annotations

import json
import re
import struct
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

REPO = Path(sys.argv[1] if len(sys.argv) > 1 else "/srv/a3s/repo")
OUT = Path(sys.argv[2] if len(sys.argv) > 2 else Path(__file__).resolve().parent.parent / "arsenal" / "catalog.json")
GAME = Path(sys.argv[3] if len(sys.argv) > 3 else "/home/amp/.ampdata/instances/Arma301/arma3/233780")
ROOTS = ("CfgWeapons", "CfgMagazines", "CfgVehicles", "CfgGlasses", "CfgMagazineWells")


# ---------- PBO ----------
def lzss(data: bytes, out_len: int) -> bytes:
    out = bytearray()
    i = 0
    while len(out) < out_len and i < len(data):
        flags = data[i]
        i += 1
        for bit in range(8):
            if len(out) >= out_len or i >= len(data):
                break
            if flags & (1 << bit):
                out.append(data[i])
                i += 1
            else:
                rpos = len(out) - ((data[i] | ((data[i + 1] & 0xF0) << 4)))
                rlen = (data[i + 1] & 0x0F) + 3
                i += 2
                for k in range(rlen):
                    p = rpos + k
                    out.append(out[p] if 0 <= p < len(out) else 0x20)
    return bytes(out[:out_len])


def pbo_files(path: Path, want) -> dict[str, bytes]:
    """The files in a PBO whose name `want` accepts."""
    out = {}
    with open(path, "rb") as f:
        head = f.read(1 << 20)
        i = 0

        def cstr():
            nonlocal i
            j = head.index(b"\0", i)
            s = head[i:j]
            i = j + 1
            return s.decode("latin1")

        entries = []
        try:
            while True:
                name = cstr()
                mime, orig, _res, _ts, size = struct.unpack("<5I", head[i:i + 20])
                i += 20
                if name == "" and mime == 0x56657273:
                    while cstr():
                        pass
                    continue
                if name == "":
                    break
                entries.append((name, mime, orig, size))
        except (ValueError, struct.error):
            return out
        off = i
        for name, mime, orig, size in entries:
            if want(name.lower()):
                f.seek(off)
                data = f.read(size)
                if mime == 0x43707273 and orig:
                    data = lzss(data, orig)
                out[name] = data
            off += size
    return out


# ---------- rapified config ----------
class Cls:
    __slots__ = ("name", "base", "vals", "kids", "up", "order")

    def __init__(self, name, base, up):
        self.name, self.base, self.up = name, base, up
        self.vals: dict = {}
        self.kids: dict[str, Cls] = {}
        self.order = 0


def read_rap(data: bytes):
    if data[:4] != b"\0raP":
        return None
    pos = 0

    def u8():
        nonlocal pos
        pos += 1
        return data[pos - 1]

    def cint():
        nonlocal pos
        v = sh = 0
        while True:
            b = data[pos]
            pos += 1
            v |= (b & 0x7F) << sh
            sh += 7
            if not b & 0x80:
                return v

    def cstr():
        nonlocal pos
        j = data.index(b"\0", pos)
        s = data[pos:j].decode("latin1")
        pos = j + 1
        return s

    def arr():
        nonlocal pos
        n = cint()
        a = []
        for _ in range(n):
            t = u8()
            if t == 0:
                a.append(cstr())
            elif t == 1:
                a.append(struct.unpack("<f", data[pos:pos + 4])[0]); pos += 4
            elif t == 2:
                a.append(struct.unpack("<i", data[pos:pos + 4])[0]); pos += 4
            elif t == 3:
                a.append(arr())
            elif t == 6:
                a.append(struct.unpack("<q", data[pos:pos + 8])[0]); pos += 8
            else:
                a.append(None)
        return a

    def body(at, node):
        nonlocal pos
        pos = at
        node.base = cstr() or None
        n = cint()
        kids = []
        for _ in range(n):
            t = u8()
            if t == 0:
                name = cstr()
                off = struct.unpack("<I", data[pos:pos + 4])[0]; pos += 4
                kids.append((name, off))
            elif t == 1:
                st = u8()
                name = cstr()
                if st == 0:
                    node.vals[name.lower()] = cstr()
                elif st in (1,):
                    node.vals[name.lower()] = struct.unpack("<f", data[pos:pos + 4])[0]; pos += 4
                elif st in (2,):
                    node.vals[name.lower()] = struct.unpack("<i", data[pos:pos + 4])[0]; pos += 4
                elif st == 6:
                    node.vals[name.lower()] = struct.unpack("<q", data[pos:pos + 8])[0]; pos += 8
                else:
                    node.vals[name.lower()] = cstr()
            elif t == 2:
                name = cstr()
                node.vals[name.lower()] = arr()
            elif t == 3:
                cstr()
            elif t == 4:
                cstr()
            elif t == 5:
                pos += 4
                name = cstr()
                node.vals[name.lower() + "+"] = arr()
        for name, off in kids:
            k = Cls(name, None, node)
            body(off, k)
            node.kids[name.lower()] = k

    root = Cls("", None, None)
    body(16, root)
    return root


_TOK = re.compile(r'"(?:[^"]|"")*"|[A-Za-z0-9_.\-+*/]+|\[\]|\+=|[{}:;=,]')


def read_cpp(text: str):
    """A plain-text config.cpp after preprocessing: classes, scalars, arrays. Macros are not expanded."""
    # comments, but not inside strings ("http://...")
    text = re.sub(r'("(?:[^"\n]|"")*")|//[^\n]*|/\*.*?\*/', lambda m: m.group(1) or "", text, flags=re.S)
    text = "\n".join(l for l in text.splitlines() if not l.lstrip().startswith("#"))
    toks = _TOK.findall(text)
    i = 0

    def val(t):
        if t.startswith('"'):
            return t[1:-1].replace('""', '"')
        try:
            return int(t)
        except ValueError:
            try:
                return float(t)
            except ValueError:
                return t

    def arr():
        nonlocal i
        out = []
        i += 1  # {
        while i < len(toks) and toks[i] != "}":
            if toks[i] == "{":
                out.append(arr())
            elif toks[i] != ",":
                out.append(val(toks[i]))
                i += 1
            else:
                i += 1
        i += 1
        return out

    def body(node):
        nonlocal i
        while i < len(toks) and toks[i] != "}":
            t = toks[i]
            if t == "class":
                name = toks[i + 1]; i += 2
                base = None
                if i < len(toks) and toks[i] == ":":
                    base = toks[i + 1]; i += 2
                if i < len(toks) and toks[i] == "{":
                    i += 1
                    k = Cls(name, base, node)
                    body(k)
                    i += 1  # }
                    node.kids[name.lower()] = k
                # forward declarations are skipped
            elif t in ("enum",):
                while i < len(toks) and toks[i] != "}":
                    i += 1
                i += 1
            elif t == "delete":
                i += 2
            elif t == ";":
                i += 1
            elif i + 1 < len(toks) and toks[i + 1] == "[]":
                op = toks[i + 2]
                i += 3
                v = arr() if toks[i] == "{" else [val(toks[i])]
                node.vals[t.lower() + ("+" if op == "+=" else "")] = v
            elif i + 1 < len(toks) and toks[i + 1] == "=":
                parts = []
                i += 2
                while i < len(toks) and toks[i] not in (";", "}"):
                    parts.append(toks[i]); i += 1
                node.vals[t.lower()] = val(parts[0]) if len(parts) == 1 else " ".join(parts)
            else:
                i += 1

    root = Cls("", None, None)
    body(root)
    return root


def cpp_configs(pbo: Path) -> list:
    """config.cpp files of a PBO with their #includes resolved inside the PBO (some mods hide the config that way)."""
    first = pbo_files(pbo, lambda s: s.endswith("config.cpp"))
    if not first:
        return []
    want = {}
    for name, data in first.items():
        d = name.rsplit("\\", 1)[0] + "\\" if "\\" in name else ""
        for inc in re.findall(rb'#include\s+"([^"]+)"', data):
            inc = inc.decode("utf8", "replace").encode("utf8").decode("latin1").replace("/", "\\")
            want[(d + inc).lower()] = name
    extra = pbo_files(pbo, lambda s: s.lower() in want) if want else {}
    out = []
    for name, data in first.items():
        text = data.decode("utf8", "replace")
        d = name.rsplit("\\", 1)[0] + "\\" if "\\" in name else ""
        def sub(m):
            key = (d + m.group(1).encode("utf8").decode("latin1").replace("/", "\\")).lower()
            hit = next((v for k, v in extra.items() if k.lower() == key), None)
            return hit.decode("utf8", "replace") if hit and hit[:4] != b"\0raP" and hit[:4] != b"ODOL" else ""
        text = re.sub(r'#include\s+"([^"]+)"', sub, text)
        try:
            out.append(read_cpp(text))
        except Exception as e:  # noqa: BLE001
            print("skip cpp", pbo.name, name, e, file=sys.stderr)
    return out


def merge_top(top: Cls, cfg: Cls, order: int):
    """The item roots, plus the root-level helper classes they inherit from (CBA's rail slots are such)."""
    keep = {r.lower() for r in ROOTS}
    sub = Cls("", None, None)
    sub.kids = {k: c for k, c in cfg.kids.items() if k in keep or not k.startswith("cfg")}
    merge(top, sub, order)


def merge(dst: Cls, src: Cls, order: int):
    """Later configs extend or override earlier definitions of the same class."""
    if src.base is not None or not dst.vals and not dst.kids:
        dst.base = src.base if src.base is not None else dst.base
    for k, v in src.vals.items():
        if k.endswith("+"):
            dst.vals[k[:-1]] = list(dst.vals.get(k[:-1], [])) + list(v)
        else:
            dst.vals[k] = v
    for k, c in src.kids.items():
        if k in dst.kids:
            merge(dst.kids[k], c, order)
        else:
            c.up = dst
            c.order = order
            dst.kids[k] = c


# ---------- inheritance ----------
def parent(c: Cls) -> Cls | None:
    if not c.base:
        return None
    b = c.base.lower()
    scope = c.up
    while scope is not None:
        # a base class is looked up in the enclosing class, including what that class inherits
        s = scope
        seen = 0
        while s is not None and seen < 64:
            k = s.kids.get(b)
            if k is not None and k is not c:
                return k
            s = parent(s)
            seen += 1
        scope = scope.up
    return None


def get(c: Cls | None, key: str, default=None):
    key = key.lower()
    seen = 0
    while c is not None and seen < 64:
        if key in c.vals:
            return c.vals[key]
        c = parent(c)
        seen += 1
    return default


def kid(c: Cls | None, name: str) -> Cls | None:
    name = name.lower()
    seen = 0
    while c is not None and seen < 64:
        if name in c.kids:
            return c.kids[name]
        c = parent(c)
        seen += 1
    return None


def chain(c: Cls):
    out = []
    while c is not None and len(out) < 64:
        out.append(c.name)
        c = parent(c)
    return out


# ---------- stringtables ----------
def read_stringtable(data: bytes, table: dict):
    try:
        root = ET.fromstring(data)
    except ET.ParseError:
        return
    for key in root.iter("Key"):
        kid_ = key.get("ID")
        if not kid_:
            continue
        en = key.find("English")
        if en is None:
            en = key.find("Original")
        if en is not None and en.text and kid_.lower() not in table:
            table[kid_.lower()] = en.text.strip()


def read_stringtable_bin(data: bytes, table: dict):
    """HEMTT's binarised stringtable (BLMX): languages, per-language offsets, keys, then strings per language in key order."""
    if data[:4] != b"BLMX":
        return
    pos = 4
    nl = struct.unpack("<I", data[pos:pos + 4])[0]; pos += 4
    for _ in range(nl):
        pos = data.index(b"\0", pos) + 1
    n = struct.unpack("<I", data[pos:pos + 4])[0]; pos += 4
    offs = struct.unpack(f"<{n}I", data[pos:pos + 4 * n]); pos += 4 * n
    nk = struct.unpack("<I", data[pos:pos + 4])[0]; pos += 4
    keys = []
    for _ in range(nk):
        j = data.index(b"\0", pos); keys.append(data[pos:j].decode("utf8", "replace")); pos = j + 1
    pos = offs[0] + 4
    for k in keys:
        j = data.index(b"\0", pos)
        if k.lower() not in table:
            table[k.lower()] = data[pos:j].decode("utf8", "replace").strip()
        pos = j + 1


def main():
    top = Cls("", None, None)
    roots = {}
    strings: dict[str, str] = {}
    game = sorted(GAME.glob("dta/*.pbo")) + sorted(GAME.glob("[Aa]ddons/*.pbo")) + sorted(p for p in GAME.glob("*/[Aa]ddons/*.pbo") if not p.parts[-3].startswith("@"))
    pbos = game + sorted(REPO.glob("@*/[Aa]ddons/*.pbo"))
    print(f"{len(game)} game PBOs", file=sys.stderr)
    print(f"{len(pbos)} PBOs", file=sys.stderr)
    for n, pbo in enumerate(pbos):
        files = pbo_files(pbo, lambda s: s.endswith("config.bin") or s.endswith("stringtable.xml") or s.endswith("stringtable.bin"))
        cfgs = []
        if not any(k.lower().endswith("config.bin") for k in files):
            cfgs = cpp_configs(pbo)
        for cfg in cfgs:
            merge_top(top, cfg, n)
        for name, data in files.items():
            if name.lower().endswith("stringtable.bin"):
                read_stringtable_bin(data, strings)
                continue
            if name.lower().endswith("stringtable.xml"):
                read_stringtable(data, strings)
                continue
            try:
                cfg = read_rap(data)
            except Exception as e:  # noqa: BLE001
                print("skip", pbo.name, name, e, file=sys.stderr)
                continue
            if not cfg:
                continue
            merge_top(top, cfg, n)
    print(f"{len(strings)} strings", file=sys.stderr)

    def text(v):
        if not isinstance(v, str):
            return ""
        v = v.strip()
        if v.startswith("$"):
            return strings.get(v[1:].lower(), v)
        return v

    for r in ROOTS:
        roots[r.lower()] = top.kids.get(r.lower()) or Cls(r, None, top)
    W, M, V, G, MW = (roots[r.lower()] for r in ROOTS)

    def num(v, d=0):
        return v if isinstance(v, (int, float)) else d

    def container_load(cname):
        c = V.kids.get(str(cname).lower()) if cname else None
        return num(get(c, "maximumLoad"), 0) if c else 0

    wells = {}
    for k, c in MW.kids.items():
        mags = []
        for key, v in c.vals.items():
            if isinstance(v, list):
                mags += [x for x in v if isinstance(x, str)]
        wells[k] = mags

    def weapon_mags(c):
        mags = [m for m in get(c, "magazines", []) or [] if isinstance(m, str)]
        for w in get(c, "magazineWell", []) or []:
            if isinstance(w, str):
                mags += wells.get(w.lower(), [])
        return list(dict.fromkeys(mags))

    def compat(c, slot):
        """Attachments a weapon slot takes: compatibleItems is a list or a class of name = 1 entries."""
        wsi = kid(c, "WeaponSlotsInfo")
        s = kid(wsi, slot) if wsi else None
        if not s:
            return []
        out = []
        ci = get(s, "compatibleItems")
        if isinstance(ci, list):
            out += [x for x in ci if isinstance(x, str)]
        cc = kid(s, "compatibleItems")
        seen = 0
        while cc is not None and seen < 32:
            out += [k for k, v in cc.vals.items() if v in (1, 1.0)]
            cc = parent(cc)
            seen += 1
        return list(dict.fromkeys(x.lower() for x in out))

    muzzle_mags: dict[str, list] = {}
    for wc in W.kids.values():
        for mk, mc in wc.kids.items():
            if "magazines" in mc.vals or "magazinewell" in mc.vals:
                got = weapon_mags(mc)
                if got and mk not in muzzle_mags:
                    muzzle_mags[mk] = got

    items = []
    # ItemInfo types: 101 muzzle, 201 optic, 301 pointer, 302 bipod, 605 headgear, 616 NVG, 701 vest, 801 uniform
    SLOT = {101: "muzzle", 201: "optic", 301: "pointer", 302: "bipod", 605: "headgear", 616: "nvg", 701: "vest", 801: "uniform"}
    SIM = {"itemmap": "map", "itemcompass": "compass", "itemwatch": "watch", "itemgps": "gps", "itemradio": "radio",
           "nvgoggles": "nvg", "binocular": "binocular", "itemminedetector": "item"}
    for k, c in W.kids.items():
        if num(get(c, "scope"), 0) < 2:
            continue
        name = text(get(c, "displayName"))
        if not name:
            continue
        t = int(num(get(c, "type"), 0))
        sim = str(get(c, "simulation", "") or "").lower()
        ii = kid(c, "ItemInfo")
        it = int(num(get(ii, "type"), 0)) if ii else 0
        e = {"c": c.name, "n": name}
        if "CBA_MiscItem" in chain(c) or (ii is not None and "CBA_MiscItem_ItemInfo" in chain(ii)):
            e["s"] = "item"
        elif t == 1:
            e["s"] = "primary"
        elif t == 2:
            e["s"] = "handgun"
        elif t == 4:
            e["s"] = "launcher"
        elif sim == "nvgoggles":
            e["s"] = "nvg"
        elif t == 4096 or sim == "binocular":
            e["s"] = "binocular"
        elif sim in SIM and sim != "binocular":
            e["s"] = SIM[sim]
        elif it in SLOT:
            e["s"] = SLOT[it]
        else:
            e["s"] = "item"
        if e["s"] == "binocular":
            e["m"] = num(get(kid(c, "WeaponSlotsInfo"), "mass"), 0)
        elif e["s"] in ("primary", "handgun", "launcher"):
            e["m"] = num(get(kid(c, "WeaponSlotsInfo"), "mass"), 0)
            e["mags"] = weapon_mags(c)
            for slot, key in (("MuzzleSlot", "muz"), ("CowsSlot", "opt"), ("PointerSlot", "ptr"), ("UnderBarrelSlot", "bip")):
                v = compat(c, slot)
                if v:
                    e[key] = v
            # second muzzles (UGL) and their magazines
            ugl = []
            for mz in get(c, "muzzles", []) or []:
                if isinstance(mz, str) and mz.lower() != "this":
                    mc = kid(c, mz)
                    got = weapon_mags(mc) if mc else []
                    # 'class X: X {}' inside a weapon can point at a muzzle the engine finds but this reader does not
                    ugl += got or muzzle_mags.get(mz.lower(), [])
            if ugl:
                e["ugl"] = list(dict.fromkeys(ugl))
            # preset weapons carry attachments as LinkedItems
            li = kid(c, "LinkedItems")
            if li:
                e["linked"] = [str(get(x, "item", "")) for x in li.kids.values() if get(x, "item")]
            e["base"] = str(get(c, "baseWeapon", "") or "")
        if e["s"] not in ("primary", "handgun", "launcher", "binocular"):
            e["m"] = num(get(ii, "mass"), 0) if ii else num(get(c, "mass"), 0)
            if e["s"] in ("uniform", "vest"):
                e["load"] = container_load(get(ii, "containerClass"))
            if e["s"] == "uniform":
                e["unit"] = str(get(ii, "uniformClass", "") or "")
        items.append(e)

    for k, c in M.kids.items():
        if num(get(c, "scope"), 0) < 2:
            continue
        name = text(get(c, "displayName"))
        if not name:
            continue
        items.append({"c": c.name, "n": name, "s": "magazine", "m": num(get(c, "mass"), 0), "ammo": int(num(get(c, "count"), 1)),
                      "short": text(get(c, "displayNameShort"))})

    for k, c in V.kids.items():
        if num(get(c, "scope"), 0) < 2 or num(get(c, "isBackpack"), 0) != 1:
            continue
        name = text(get(c, "displayName"))
        if name:
            items.append({"c": c.name, "n": name, "s": "backpack", "m": num(get(c, "mass"), 0), "load": num(get(c, "maximumLoad"), 0)})

    for k, c in G.kids.items():
        if num(get(c, "scope"), 0) < 2:
            continue
        name = text(get(c, "displayName"))
        if name:
            items.append({"c": c.name, "n": name, "s": "facewear", "m": num(get(c, "mass"), 0)})

    # vehicles, for the Stores page (which one to spawn for a stores column): class -> display name, kind
    veh = {}
    for k, c in V.kids.items():
        if num(get(c, "scope"), 0) < 2 or num(get(c, "isBackpack"), 0) == 1:
            continue
        ch = chain(c)
        kind = next((x for x in ("Helicopter", "Plane", "Tank", "Wheeled_APC_F", "Car", "Ship", "StaticWeapon") if x in ch), None)
        name = text(get(c, "displayName"))
        if kind and name:
            veh[c.name] = {"n": name, "k": kind, "f": text(get(c, "faction")) or ""}
    VOUT = OUT.with_name("vehicles.json")
    VOUT.write_text(json.dumps(veh, separators=(",", ":"), ensure_ascii=False))
    VOUT.chmod(0o644)
    print(f"{len(veh)} vehicles -> {VOUT}", file=sys.stderr)
    for e in items:
        for k in ("m", "load"):
            if k in e:
                e[k] = round(float(e[k]), 2)
        for k in [k for k, v in e.items() if v in ("", [], None)]:
            del e[k]
    OUT.parent.mkdir(parents=True, exist_ok=True)
    tmp = OUT.with_suffix(".tmp")
    tmp.write_text(json.dumps({"items": items}, separators=(",", ":"), ensure_ascii=False))
    tmp.chmod(0o644)
    tmp.replace(OUT)  # the cockpit reads the new catalog on its next CEFO request
    by = {}
    for e in items:
        by[e["s"]] = by.get(e["s"], 0) + 1
    print(f"{len(items)} items -> {OUT} ({OUT.stat().st_size // 1024} KiB)", by, file=sys.stderr)


if __name__ == "__main__":
    main()
