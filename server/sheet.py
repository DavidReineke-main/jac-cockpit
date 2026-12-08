"""The CEFO spreadsheet, read as it is.

Each CEFO or STORES tab holds one slot per column: the unit, the role (or vehicle) under it, then one line per item
("4x 5.56mm 30rnd Mag"). Column B carries the tab's important information, notes and changelog.
The MASTER tab has a "Classes" column: the Arma classes each CEFO wording stands for.
"""
from __future__ import annotations

import csv
import io
import re
import time

import httpx

LINE = re.compile(r"^\s*(\d+)\s*x\s*(.+?)\s*$", re.I)
TAB_KIND = (("stores", re.compile(r"STORES", re.I)), ("cefo", re.compile(r"CEFO", re.I)))
TAB_SKIP = re.compile(r"MASTER|^_|^Labels$", re.I)
CACHE_SECONDS = 120

_cache: dict[str, tuple[float, object]] = {}


def clear_cache() -> None:
    _cache.clear()


def slug(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", (s or "").lower()).strip("-") or "x"


def col_letter(i: int) -> str:
    """0-based column index -> A, B, …, AA"""
    s, c = "", i + 1
    while c:
        c, r = divmod(c - 1, 26)
        s = chr(65 + r) + s
    return s


def label_key(s: str) -> str:
    return " ".join((s or "").lower().split())


def split_line(raw: str) -> tuple[int | None, str]:
    m = LINE.match(raw or "")
    return (int(m.group(1)), " ".join(m.group(2).split())) if m else (None, " ".join((raw or "").split()))


def choose_options(label: str) -> list[str]:
    """'Choose: L85A3 or L85A3 w/ L123A2 Ladder' -> both options (also 'ASM/NLAW', 'A, B')."""
    m = re.match(r"^\s*choose\s*:\s*(.+)$", label or "", re.I)
    if not m:
        return []
    parts = re.split(r"\s+or\s+|\s*,\s*", m.group(1))
    if len(parts) == 1:
        parts = m.group(1).split("/")
    return [p.strip() for p in parts if p.strip()]


async def _get(url: str, params: dict | None = None) -> str:
    async with httpx.AsyncClient(timeout=30, follow_redirects=True) as c:
        r = await c.get(url, params=params)
    if r.status_code != 200:
        raise RuntimeError(f"{url} answered {r.status_code}")
    return r.text


async def tab_list(sheet_id: str) -> list[dict]:
    key = "tabs:" + sheet_id
    hit = _cache.get(key)
    if hit and time.time() - hit[0] < CACHE_SECONDS:
        return hit[1]  # type: ignore[return-value]
    html = await _get(f"https://docs.google.com/spreadsheets/d/{sheet_id}/htmlview")
    tabs = []
    for m in re.finditer(r'items\.push\(\{name: "((?:[^"\\]|\\.)*)", pageUrl: "[^"]*?gid=(\d+)', html):
        name = re.sub(r"\\(?:x([0-9a-fA-F]{2})|u([0-9a-fA-F]{4})|(.))",
                      lambda e: chr(int(e.group(1) or e.group(2), 16)) if (e.group(1) or e.group(2)) else e.group(3), m.group(1))
        kind = next((k for k, rx in TAB_KIND if rx.search(name)), None)
        tabs.append({"gid": m.group(2), "name": name, "title": " ".join(name.split()),
                     "kind": None if TAB_SKIP.search(name) else kind, "master": bool(re.search(r"MASTER", name, re.I))})
    if not tabs:
        raise RuntimeError("The spreadsheet is not readable by link (no tabs found)")
    _cache[key] = (time.time(), tabs)
    return tabs


async def tab_rows(sheet_id: str, gid: str, force: bool = False) -> list[list[str]]:
    key = f"csv:{sheet_id}:{gid}"
    hit = _cache.get(key)
    if hit and not force and time.time() - hit[0] < CACHE_SECONDS:
        return hit[1]  # type: ignore[return-value]
    try:  # the export keeps every row from row 1, so row numbers match the sheet
        text = await _get(f"https://docs.google.com/spreadsheets/d/{sheet_id}/export", {"format": "csv", "gid": gid})
    except Exception:
        if hit:
            return hit[1]  # type: ignore[return-value]
        text = await _get(f"https://docs.google.com/spreadsheets/d/{sheet_id}/gviz/tq", {"tqx": "out:csv", "gid": gid, "headers": "0"})
    rows = list(csv.reader(io.StringIO(text)))
    _cache[key] = (time.time(), rows)
    return rows


def parse_tab(rows: list[list[str]], gid: str, name: str, kind: str) -> dict:
    """Slots (one per column with item lines under a role) and the tab's information column."""
    width = max((len(r) for r in rows), default=0)
    rows = [r + [""] * (width - len(r)) for r in rows]
    starts = []
    for c in range(2, width):
        first = next((i for i, r in enumerate(rows) if LINE.match(r[c])), None)
        if first is None or first < 1:
            continue
        role = " ".join(rows[first - 1][c].split())
        if not role or LINE.match(role):
            continue
        if sum(1 for r in rows[first:] if LINE.match(r[c])) < 2:
            continue
        starts.append((c, first, role))
    slots, seen = [], {}
    for n, (c, first, role) in enumerate(starts):
        unit = ""
        if first >= 2:  # merged unit cells keep their text in one column of the merge, not always the slot's own
            prev_col = starts[n - 1][0] if n else 1
            next_col = starts[n + 1][0] if n + 1 < len(starts) else width
            for cc in [*range(c, prev_col, -1), *range(c + 1, next_col)]:
                unit = " ".join(rows[first - 2][cc].split())
                if unit and not unit.startswith("📋"):
                    break
                unit = ""
        cells = [r[c] for r in rows[first:]]
        while cells and not cells[-1].strip():
            cells.pop()
        k = f"{gid}:{slug(unit)}:{slug(role)}"
        seen[k] = seen.get(k, 0) + 1
        if seen[k] > 1:
            k += f":{seen[k]}"
        lines = []
        for raw in cells:
            q, lab = split_line(raw)
            lines.append({"raw": raw, "qty": q, "label": lab})
        slots.append({"key": k, "gid": gid, "tab": name, "kind": kind, "unit": unit, "role": role,
                      "col": col_letter(c), "first_row": first + 1, "lines": lines})
    info = []
    for r in rows:
        a, b = r[1].strip() if width > 1 else "", r[2].strip() if width > 2 else ""
        if a or b:
            info.append([a, b])
    return {"gid": gid, "name": name, "kind": kind, "slots": slots, "info": info}


def parse_master(rows: list[list[str]]) -> dict[str, dict]:
    """MASTER SHEET ALLOCATION: label (column B) -> classes (the 'Classes' column). Returns class(lower) -> {class, label}."""
    width = max((len(r) for r in rows), default=0)
    head = next(((i, r.index("Classes")) for i, r in enumerate(rows[:10]) if "Classes" in r), None)
    out: dict[str, dict] = {}
    if not head:
        return out
    hi, ci = head
    for r in rows[hi + 1:]:
        r = r + [""] * (width - len(r))
        label = " ".join(r[1].split())
        if not label:
            continue
        for cl in (x.strip() for x in r[ci].split(",")):
            if cl and cl.lower() not in out:
                out[cl.lower()] = {"c": cl, "label": label}
    return out
