"""Tests run against a throw-away database and a fixed ORBAT; nothing talks to Google or the forum."""
import os
import sys
from pathlib import Path

import pytest

os.environ.setdefault("SESSION_SECRET", "test")
os.environ.setdefault("COOKIE_SECURE", "0")
os.environ.setdefault("DEV_LOGIN", "1")
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from server import config, sheets  # noqa: E402

ORBAT = [
    {"sq": "JAC HQ", "fl": "JAC 2IC", "name": "A. Boss", "rank": "Flt Lt", "pos": "Air Wing 2IC", "uid": "1"},
    {"sq": "No. 18", "fl": "C Flight (Wed)", "name": "C. Lead", "rank": "Fg Off", "pos": "Flight Commander", "uid": "2"},
    {"sq": "No. 18", "fl": "C Flight (Wed)", "name": "C. Second", "rank": "FSAcr", "pos": "Flight Second in Command", "uid": "3"},
    {"sq": "No. 18", "fl": "B Flight (Sun)", "name": "B. Crew", "rank": "A/SAcr", "pos": "Aircrew", "uid": "4"},
    {"sq": "No. 18", "fl": "C Flight (Wed)", "name": "T. Dustan", "rank": "SAcr", "pos": "Aircrew", "uid": "5"},
    {"sq": "No. 662", "fl": "B Flight (Sun)", "name": "S. Lt", "rank": "2Lt", "pos": "In Command", "uid": "6"},
    {"sq": "No. 662", "fl": "C Flight (Wed)", "name": "G. Gunner", "rank": "Air Tpr", "pos": "Gunner", "uid": "7"},
    {"sq": "ALIC", "fl": "B Flight", "name": "J. Tac", "rank": "LCpl", "pos": "JTAC", "uid": "8"},
    {"sq": "No. 18 Crew Reserve", "fl": "A Flight", "name": "R. Serve", "rank": "A/SAcr", "pos": "Aircrew", "uid": "9"},
]


@pytest.fixture(autouse=True)
def isolated(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "DB_PATH", str(tmp_path / "test.db"))

    async def people():
        return [dict(p) for p in ORBAT]

    monkeypatch.setattr(sheets, "people", people)
    yield


@pytest.fixture
def client():
    from fastapi.testclient import TestClient
    from server import loadouts
    from server.app import app

    async def no_warm():
        return None

    loadouts_warm = loadouts.warm
    loadouts.warm = no_warm
    with TestClient(app) as c:
        yield c
    loadouts.warm = loadouts_warm


def login(client, uid):
    assert client.get("/auth/dev", params={"uid": uid}).status_code == 200
    return client


@pytest.fixture
def as_user(client):
    return lambda uid: login(client, uid)
