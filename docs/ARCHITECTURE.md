# Architecture

The cockpit is one small FastAPI service and one page without a build step. The Google Sheets stay the source of truth; the server reads them, adds sign-in, permissions and the entries members make, and matches CEFO and stores tabs to Arma classes.

```
 Google Sheets / Docs ──CSV, text──▶ ┌──────────────────────────────┐
 Forum (public profiles) ──────────▶ │ FastAPI  server/             │◀──▶ SQLite (entries, links, receipts)
 arsenal/*.json (built from mods) ─▶ │                              │
                                     └──────────────┬───────────────┘
                                                    │ /api/*, /static/*, /
                                              index.html + static/
```

## Server (`server/`)

| Module | What it holds |
|---|---|
| `app.py` | Builds the app: session middleware, routers, `/static`, `/`, warming the CEFO cache at start |
| `config.py` | Environment (`SESSION_SECRET`, `DB_PATH`, …), the sheets' ids, the Google Forms' field ids |
| `db.py` | SQLite: `entries` (append only, newest row per type and key wins), `links`, `receipts`; one closed connection per use |
| `sheets.py` | One shared HTTP client; sheets as CSV and docs as text, cached; the ORBAT as people |
| `access.py` | Roles from the ORBAT (scopes `all`, `sq:`, `fl:`, `night:`, `crew:`, `act:`, `self`), `can_edit`, positions by rank, Night IC / 2IC |
| `policy.py` | Rules superiors set for the posts below (deny, hide, tasks, forms), cleaning them, reading a Google Form |
| `auth.py` | The signed-in person (`current`, `require_member`) |
| `cefo.py` | The matcher: CEFO and stores text to arsenal classes (pure functions over `arsenal/*.json`) |
| `loadouts.py` | A CEFO or stores tab matched, with the fixes and settings from Setup; the review list of unsure lines |
| `vehicles.py` | The vehicle list (cockpit setting or Google Doc), which vehicle a stores column is, identifiers per company night |
| `presets.py` | RLC presets (setting or Google Doc), matching them to stores columns, the RLC export string |
| `adverts.py` | Advertising: its own team (lead, post, view), the schedule from rhythm, limit and logged posts. Entry types `advert` and `adpost`, served by `/api/adverts` to the team only |
| `forum.py` | Linking a Google account to a forum profile through a code in the forum signature |
| `routes/` | The HTTP endpoints: `auth`, `data` (sheets, entries and who may save which setting), `forms`, `receipts`, `loadouts`, `adverts` |

Permissions are checked on the server for every write; the page only hides what a post cannot do. Settings that are not tied to a post (vehicle list, presets, arsenal fixes, stores, reminders) are listed in `SETTING_RULES` in `routes/data.py`.

## Page (`index.html`, `static/`)

Plain JavaScript in classic scripts that share one global scope, loaded in this order (later files use what earlier ones define; nothing runs before `app.js` starts the page):

| File | What it holds |
|---|---|
| `core.js` | Sources, helpers (`$`, `esc`, `sendJSON`, dates), sheet parsers, the data store `D`, entries, who may do what, the deployment cycle |
| `sop.js` | Ranks and courses (SOP Section 09, 9-7), checks against the sheets |
| `staffing.js` | Staffing of a night, positions by rank, the name picker |
| `tasks.js` | App state, sending Google Forms, the Needs you tasks and reminders |
| `orbat.js`, `admin.js`, `prep.js`, `logistics.js`, `setup.js`, `cefo.js`, `stores.js` | One view each |
| `changes.js` | Inline diffs, change requests, Drive copies, the change request and presets editors |
| `adverts.js` | Advertising view, its tasks and the Posted dialog |
| `account.js` | Day / night, sign-in, the rules editor, "view as" |
| `native.js` | Only in the desktop app (`window.jacNative`): sign-in with the forum, posting threads, the forums read into Admin |
| `loa.js` | Forum feeds read in the desktop app (MyBB `syndication.php`, with the member's login), dates read out of posts (tested by `node tests/test_loa.js`), Night prep, LOAs |
| `reports.js` | The report of a No. 18 night against the forum: tick, the tick taken back when the forum does not show it, the No. 18 HQ / JAC HQ override (the server keeps `reportOvr` theirs) and the override list for JAC HQ in Admin |
| `app.js` | The view registry, router, page-wide events, start |

Every view is a function that returns HTML for `#view`; `route()` renders the current one, events are delegated on `document` through `data-*` attributes. `static/` is served with `Cache-Control: no-cache`, so browsers revalidate and see a deploy at once.

## Desktop app (`native/`)

Electron. The cockpit window loads the server's page; a Forum window keeps the member's forum login in its own session. `window.jacNative` (preload) lets the cockpit page, and only the configured server's page, ask the main process to read forum pages, list a forum's threads, post (after a confirmation) and put the sign-in code into the signature. See [native/README.md](../native/README.md).

## Tests

```bash
.venv/bin/pip install -r server/requirements-dev.txt
.venv/bin/pytest -q
```

The tests use a throw-away database and a fixed ORBAT; nothing talks to Google or the forum.

## Not built yet

- The attendance tracker read into the cockpit (in the desktop app, with the member's own forum login).
- A Google service account, so the sheets can stop being shared by link.
- Writing back to the course tracker and Unit Attendance.
