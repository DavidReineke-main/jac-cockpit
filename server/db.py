"""SQLite storage. Everything members change is an append-only row in `entries`; the newest row per type and key wins."""
from __future__ import annotations

import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator

from . import config

SCHEMA = """
create table if not exists links(google_sub text primary key, email text, forum_uid text, forum_display text, linked_at text);
create table if not exists entries(id integer primary key, ts text, type text, key text, payload text, author_uid text);
create table if not exists receipts(id text primary key, ts text, mime text, data blob, author_uid text);
create index if not exists entries_type_key on entries(type, key, id);
"""
_ready: set[str] = set()


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


@contextmanager
def connect() -> Iterator[sqlite3.Connection]:
    """A connection that commits on success, rolls back on error and is always closed."""
    path = config.DB_PATH
    if path not in _ready:
        Path(path).parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(path)
    try:
        if path not in _ready:
            con.executescript(SCHEMA)
            _ready.add(path)
        with con:
            yield con
    finally:
        con.close()


# ---------- entries ----------
def add_entry(etype: str, key: str, payload: Any, author: str | None, ts: str | None = None, *, text: str | None = None) -> str:
    ts = ts or now_iso()
    with connect() as con:
        con.execute("insert into entries(ts, type, key, payload, author_uid) values(?,?,?,?,?)",
                    (ts, etype, key, json.dumps(payload) if text is None else text, author))
    return ts


def all_entries(exclude: tuple[str, ...] = ()) -> list[dict]:
    q = "select ts, type, key, payload from entries"
    if exclude:
        q += " where type not in (%s)" % ",".join("?" * len(exclude))
    with connect() as con:
        rows = con.execute(q + " order by id", exclude).fetchall()
    return [{"ts": r[0], "type": r[1], "key": r[2], "payload": json.loads(r[3])} for r in rows]


def latest_row(etype: str, key: str) -> tuple[Any, str] | None:
    """The newest (payload, ts) of one entry."""
    with connect() as con:
        row = con.execute("select payload, ts from entries where type=? and key=? order by id desc limit 1", (etype, key)).fetchone()
    return (json.loads(row[0]), row[1]) if row else None


def latest(etype: str, key: str) -> Any:
    """The newest payload of one entry, None when there is none."""
    row = latest_row(etype, key)
    return row[0] if row else None


def latest_setting(key: str) -> Any:
    return latest("setting", key)


def history(etype: str, prefix: str = "") -> list[tuple[str, Any, str, str]]:
    """Every row of a type whose key starts with `prefix`, oldest first: (key, payload, ts, author)."""
    with connect() as con:
        rows = con.execute("select key, payload, ts, author_uid from entries where type=? and substr(key, 1, ?)=? order by id",
                           (etype, len(prefix), prefix)).fetchall()
    return [(k, json.loads(p), ts, a) for k, p, ts, a in rows]


def latest_by_key(etype: str, prefix: str = "") -> dict[str, Any]:
    """The newest payload of every key of a type (starting with `prefix`)."""
    return {k: p for k, p, _, _ in history(etype, prefix)}


def has_entry(etype: str, key: str) -> bool:
    with connect() as con:
        return con.execute("select 1 from entries where type=? and key=?", (etype, key)).fetchone() is not None


def delete_entries(etype: str, key: str) -> None:
    with connect() as con:
        con.execute("delete from entries where type=? and key=?", (etype, key))


# ---------- forum links ----------
def forum_link(google_sub: str) -> tuple[str, str] | None:
    with connect() as con:
        row = con.execute("select forum_uid, forum_display from links where google_sub=?", (google_sub,)).fetchone()
    return (row[0], row[1]) if row else None


def save_forum_link(google_sub: str, email: str | None, uid: str, display: str) -> None:
    with connect() as con:
        con.execute("insert or replace into links values(?,?,?,?,?)", (google_sub, email, uid, display, now_iso()))


# ---------- receipt images ----------
def save_receipt(rid: str, mime: str, data: bytes, author: str | None) -> None:
    with connect() as con:
        con.execute("insert or ignore into receipts(id, ts, mime, data, author_uid) values(?,?,?,?,?)", (rid, now_iso(), mime, data, author))


def receipt(rid: str) -> tuple[str, bytes] | None:
    with connect() as con:
        row = con.execute("select mime, data from receipts where id=?", (rid,)).fetchone()
    return (row[0], row[1]) if row else None
