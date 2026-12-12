"""Reading the unit's Google files: sheets as CSV, documents as text, cached for a few minutes."""
from __future__ import annotations

import csv
import io
import re
import time

import httpx
from fastapi import HTTPException

from . import config

_client: httpx.AsyncClient | None = None


def http() -> httpx.AsyncClient:
    """One shared client for every request to Google and the forum."""
    global _client
    if _client is None or _client.is_closed:
        _client = httpx.AsyncClient(timeout=30, follow_redirects=True)
    return _client


async def close() -> None:
    if _client is not None and not _client.is_closed:
        await _client.aclose()


def squash(s: str | None) -> str:
    return re.sub(r"\s+", " ", s or "").strip()


# ---------- sheets as CSV ----------
_cache: dict[str, tuple[float, str]] = {}
_just_sent: dict[str, float] = {}
_extra: dict[str, tuple[str, str]] = {}  # tabs found at run time (CEFO and stores tabs): key -> (sheet id, gid)


def source(name: str) -> tuple[str, str]:
    return config.SHEETS.get(name) or _extra[name]


def register(name: str, sid: str, gid: str) -> None:
    """Make a tab found at run time readable under `name` (a new address forgets what was cached)."""
    if _extra.get(name) != (sid, gid):
        _extra[name] = (sid, gid)
        _cache.pop(name, None)


async def sheet_csv(name: str, max_age: int = config.CACHE_SECONDS) -> str:
    hit = _cache.get(name)
    if hit and time.time() - hit[0] < max_age:
        return hit[1]
    sid, gid = source(name)
    r = await http().get(f"https://docs.google.com/spreadsheets/d/{sid}/export", params={"format": "csv", "gid": gid})
    if r.status_code != 200:
        if hit:  # Google hiccups: the last copy is better than nothing
            return hit[1]
        raise HTTPException(502, f"Could not read the {name} sheet")
    _cache[name] = (time.time(), r.text)
    return r.text


# ---------- cell colours (the CSV has none) ----------
# A sheet's legend gives a colour a meaning; the cells painted in it are read from the xlsx export of that one tab.
_marks: dict[str, tuple[float, dict]] = {}
_NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
       "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
       "p": "http://schemas.openxmlformats.org/package/2006/relationships"}


def _col(ref: str) -> tuple[int, int]:
    """'S34' -> (33, 18): row and column counted from 0, as in the CSV."""
    m = re.match(r"([A-Z]+)(\d+)", ref)
    c = 0
    for ch in m.group(1):
        c = c * 26 + ord(ch) - 64
    return int(m.group(2)) - 1, c - 1


def legend_cells(xlsx: bytes, tab: str, label: str) -> dict:
    """The cells of `tab` painted in the colour the legend gives `label` (the swatch is the first painted cell right of
    the label). {'label', 'color': 'RRGGBB' or None, 'cells': [[row, col], ...]}, the swatch itself left out."""
    import xml.etree.ElementTree as ET
    import zipfile
    z = zipfile.ZipFile(io.BytesIO(xlsx))
    wb = ET.fromstring(z.read("xl/workbook.xml"))
    rid = next((s.get(f"{{{_NS['r']}}}id") for s in wb.iter(f"{{{_NS['m']}}}sheet") if s.get("name") == tab), None)
    out = {"label": label, "color": None, "cells": []}
    if not rid:
        return out
    rels = ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))
    target = next(r.get("Target") for r in rels.iter(f"{{{_NS['p']}}}Relationship") if r.get("Id") == rid)
    path = target.lstrip("/") if target.startswith("/") else "xl/" + target
    st = ET.fromstring(z.read("xl/styles.xml"))
    fills = []
    for f in st.findall("m:fills/m:fill", _NS):
        pf = f.find("m:patternFill", _NS)
        fg = pf.find("m:fgColor", _NS) if pf is not None else None
        ok = pf is not None and pf.get("patternType") not in (None, "none") and fg is not None and fg.get("rgb")
        fills.append(fg.get("rgb")[-6:].upper() if ok else None)
    xfs = [fills[int(x.get("fillId", 0))] if int(x.get("fillId", 0)) < len(fills) else None
           for x in st.findall("m:cellXfs/m:xf", _NS)]
    shared = []
    if "xl/sharedStrings.xml" in z.namelist():
        for si in ET.fromstring(z.read("xl/sharedStrings.xml")).iter(f"{{{_NS['m']}}}si"):
            shared.append("".join(t.text or "" for t in si.iter(f"{{{_NS['m']}}}t")))
    cells = []  # (row, col, colour, text)
    for c in ET.fromstring(z.read(path)).iter(f"{{{_NS['m']}}}c"):
        r, k = _col(c.get("r"))
        s = int(c.get("s", 0))
        v = c.find("m:v", _NS)
        txt = ""
        if c.get("t") == "s" and v is not None:
            txt = shared[int(v.text)]
        elif c.get("t") == "inlineStr":
            txt = "".join(t.text or "" for t in c.iter(f"{{{_NS['m']}}}t"))
        elif v is not None:
            txt = v.text or ""
        cells.append((r, k, xfs[s] if s < len(xfs) else None, txt))
    want = squash(label).lower()
    at = next(((r, k) for r, k, _, t in cells if squash(t).lower() == want), None)
    if not at:
        return out
    sw = min(((k, col) for r, k, col, _ in cells if r == at[0] and k > at[1] and col and col != "FFFFFF"), default=None)
    if not sw:
        return out
    out["color"] = sw[1]
    out["cells"] = [[r, k] for r, k, col, _ in cells if col == sw[1] and (r, k) != (at[0], sw[0])]
    return out


async def sheet_marks(name: str, tab: str, label: str, max_age: int = config.CACHE_SECONDS) -> dict:
    hit = _marks.get(name)
    if hit and time.time() - hit[0] < max_age:
        return hit[1]
    sid, _ = source(name)
    r = await http().get(f"https://docs.google.com/spreadsheets/d/{sid}/export", params={"format": "xlsx"})
    if r.status_code != 200:
        if hit:
            return hit[1]
        raise HTTPException(502, f"Could not read the colours of the {name} sheet")
    import asyncio
    data = await asyncio.to_thread(legend_cells, r.content, tab, label)
    _marks[name] = (time.time(), data)
    return data


def request_age(name: str, fresh: bool) -> int:
    """How old a cached copy may be. fresh: the refresh button asks Google again, at most every 20 seconds per sheet;
    right after a form was sent from here, its responses sheet every second or so."""
    if not fresh:
        return config.CACHE_SECONDS
    return 1 if time.time() - _just_sent.get(name, 0) < 120 else 20


def forget(name: str) -> None:
    """A form was just sent: the cached responses are out of date, the next reads ask Google."""
    _cache.pop(name, None)
    _just_sent[name] = time.time()


async def doc_text(doc_id: str) -> str | None:
    """A Google Doc as plain text, None when it cannot be read."""
    try:
        r = await http().get(f"https://docs.google.com/document/d/{doc_id}/export", params={"format": "txt"})
    except httpx.HTTPError:
        return None
    if r.status_code == 200 and "text/plain" in r.headers.get("content-type", ""):
        return r.content.decode("utf-8-sig", "replace")
    return None


# ---------- the ORBAT ----------
async def people() -> list[dict]:
    """Every row of the JAC ORBAT: squadron, flight, name, rank, post and forum user id."""
    rows = list(csv.reader(io.StringIO(await sheet_csv("orbat"))))
    out, sq, fl = [], "", ""
    for r in rows[3:]:
        r = r + [""] * 10
        if r[0].strip():
            sq, fl = squash(r[0]), ""
        if r[1].strip():
            fl = squash(r[1])
        if not r[2].strip():
            continue
        uid = re.search(r"user-(\d+)", r[6])
        out.append({"sq": sq, "fl": fl, "name": r[5].strip() or r[2].strip(), "rank": r[4].strip().rstrip("."),
                    "pos": r[8].strip(), "uid": uid.group(1) if uid else None})
    return out
