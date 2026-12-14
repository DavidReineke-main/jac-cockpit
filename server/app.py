"""JAC Admin Cockpit backend.

- Google sign-in identifies the person; a one-time forum login links the Google account to a forum user id.
- The forum user id is looked up in the ORBAT and Course Tracker to find squadron, flight, rank and post.
  That decides what the person can edit (access.py, policy.py).
- The Google Sheets stay the source of truth. The server reads them (so they can be made private later),
  caches them for a few minutes and hands the CSV to signed-in JAC members. The ORBAT is public (sheets.py).
- Entries (staffing, checklists, settings, cycle, access) live in SQLite on the server (db.py).
- CEFO and stores tabs are matched to Arma classes (cefo.py, loadouts.py, vehicles.py, presets.py).

Run:  uvicorn server.app:app --host 127.0.0.1 --port 8080
"""
from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.sessions import SessionMiddleware

from . import config, loadouts, sheets
from .routes import adverts, auth, data, forms, loadouts as loadout_routes, receipts

if not config.SESSION_SECRET:
    raise SystemExit("Set SESSION_SECRET (a long random string) in the environment")


@asynccontextmanager
async def lifespan(_: FastAPI):
    warming = asyncio.create_task(loadouts.warm())
    yield
    warming.cancel()
    await sheets.close()


app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)
app.add_middleware(SessionMiddleware, secret_key=config.SESSION_SECRET, session_cookie="jac_session",
                   max_age=30 * 24 * 3600, same_site="lax", https_only=config.COOKIE_SECURE)
for r in (auth, data, forms, receipts, loadout_routes, adverts):
    app.include_router(r.router)


class Revalidated(StaticFiles):
    """The page's scripts and styles: browsers ask again each time (cheap with ETag), so a deploy is seen at once."""

    def file_response(self, *args, **kwargs):
        resp = super().file_response(*args, **kwargs)
        resp.headers["Cache-Control"] = "no-cache"
        return resp


app.mount("/static", Revalidated(directory=config.STATIC), name="static")


@app.get("/")
async def index():
    return FileResponse(config.ROOT / "index.html", headers={"Cache-Control": "no-cache"})
