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
