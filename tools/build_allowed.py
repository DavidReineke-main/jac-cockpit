#!/usr/bin/env python3
"""Arsenal whitelist of our missions: Scripts/loadouts.sqf of every mission in mpmissions/ -> arsenal/allowed.json.

loadouts.sqf fills the ACE arsenal boxes with allowed4ib_* arrays (Weapons, Helmets, Vests, ...) and sets default
kits (kit_* arrays). The CEFO page offers only what is in there, and the matcher prefers those classes.
Every mission counts: the union of their lists. Writes only when something changed.

Run as root (the AMP instance is not readable for the cockpit's user), from cron:
    python3 tools/build_allowed.py /home/amp/.ampdata/instances/Arma301/arma3/233780/mpmissions
"""
from __future__ import annotations

import json
import os
import re
import struct
import sys
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "arsenal" / "allowed.json"


def pbo_file(path: Path, want: str) -> bytes | None:
    """One file of a PBO (no compression in mission PBOs), matched case-insensitively."""
    with open(path, "rb") as f:
        def z():
            b = bytearray()
            while (c := f.read(1)) not in (b"\0", b""):
                b += c
            return b.decode("latin1")
        ents = []
        while True:
            name = z()
            mime, _orig, _res, _ts, size = struct.unpack("<5I", f.read(20))
            if mime == 0x56657273 and not name:
                while z():
                    pass
                continue
            if not name:
                break
            ents.append((name, size))
        for name, size in ents:
            data = f.read(size)
            if name.replace("\\", "/").lower() == want.lower():
                return data
    return None


def strip_comments(s: str) -> str:
    s = re.sub(r"/\*.*?\*/", "", s, flags=re.S)
    return re.sub(r'//[^\n"]*$', "", s, flags=re.M)


def arrays(sqf: str) -> dict[str, list[str]]:
    """name = [ "a", "b" ]; -> {name: [a, b]}; nested arrays (kits) give every string in them."""
    out = {}
    for m in re.finditer(r"^\s*([A-Za-z_][\w]*)\s*=\s*\[", sqf, re.M):
        i, depth = m.end() - 1, 0
        for j in range(i, len(sqf)):
            if sqf[j] == "[":
                depth += 1
            elif sqf[j] == "]":
                depth -= 1
                if depth == 0:
                    out[m.group(1)] = [x for x in re.findall(r'"([^"]*)"', sqf[i:j]) if x]
                    break
    return out


def main():
    src = Path(sys.argv[1] if len(sys.argv) > 1 else "/home/amp/.ampdata/instances/Arma301/arma3/233780/mpmissions")
    cats: dict[str, list[str]] = {}
    kits: dict[str, list[str]] = {}
    missions = []
    vvs: dict[str, list[str]] = {}
    for pbo in sorted(src.glob("*.pbo")):
        # the vehicle spawner's lists (VVS_Car, VVS_Air, ...): which vehicles the mission offers, for the Stores page
        cfg = pbo_file(pbo, "VVS/configuration.sqf")
        if cfg is not None:
            vvs[pbo.stem] = [c for k, v in arrays(strip_comments(cfg.decode("utf-8", "replace"))).items()
                             if k in ("VVS_Car", "VVS_Air", "VVS_Ship", "VVS_Armored", "VVS_Autonomous", "VVS_Support") for c in v]
        raw = pbo_file(pbo, "Scripts/loadouts.sqf")
        if raw is None:
            continue
        missions.append(pbo.stem)
        for name, vals in arrays(strip_comments(raw.decode("utf-8", "replace"))).items():
            if name.startswith("allowed4ib_") and name != "allowed4ib_all":
                lst = cats.setdefault(name[len("allowed4ib_"):], [])
            elif name.startswith("kit_"):
                lst = kits.setdefault(name[4:], [])
            elif name == "RLC_whitelistClassNamesArray":
                lst = cats.setdefault("RLC", [])
            else:
                continue
            # ["ace_earplugs", true] in a kit is a setting, not a class
            lst += [v for v in vals if v not in lst and not (name.startswith("kit_") and v.islower())]
    if not missions:
        sys.exit(f"no Scripts/loadouts.sqf in {src}")
    every = sorted({c for k, v in cats.items() if k != "RLC" for c in v}, key=str.lower)
    data = {"missions": missions, "cats": cats, "all": every, "kits": kits, "vvs": vvs}
    text = json.dumps(data, indent=1, sort_keys=True)
    if OUT.exists() and OUT.read_text() == text:
        print(f"unchanged, {len(every)} classes from {len(missions)} missions", file=sys.stderr)
        return
    tmp = OUT.with_suffix(".tmp")
    tmp.write_text(text)
    os.chmod(tmp, 0o644)
    tmp.replace(OUT)
    print(f"written, {len(every)} classes from {', '.join(missions)}", file=sys.stderr)


if __name__ == "__main__":
    main()
