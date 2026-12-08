# CEFO Hub

One place for the CEFO of every unit: from the Sergeant Major's arsenal to the player's import and the CSM crate.

Until now three people did the same work by hand: the Sergeant Major wrote the CEFO into the sheet, every player rebuilt it in the ACE Arsenal from the sheet's words, and the logistics people typed the vehicle stores into RLC presets. Here the loadout is built once, in game, and everybody else takes it from there.

- **The Google Sheet stays the CEFO.** The hub reads every CEFO and STORES tab by link: one slot per column (unit, role, item lines), the tab's important information and changelog. The MASTER tab's *Classes* column says which Arma classes each CEFO wording stands for.
- **Sergeant Major** (Google sign-in, editor): builds the kit in the ACE Arsenal, presses Export, pastes it into the role. Before saving they see **what changes** against the current loadout (by class) and against the sheet column (by line). Items without a CEFO wording are named on the spot. The column for the sheet comes out ready to paste, or is written into the sheet with their own Google account.
- **Player**: picks the role, *Copy for ACE Arsenal*, in game ACE Arsenal › Import. Or *Build my own from it*: change counts, take things out, keep it (with Google sign-in on every device, else in the browser). The builder shows what is more than the CEFO gives.
- **Vehicle stores**: an editor pastes the vehicle's contents (an RLC preset, an ACE export or `class, count` lines); players copy the RLC preset or a fill script.
- **What changed**: every update with who, when, the item changes and how far the sheet was off. Each slot keeps its history and can go back to any version.
- **Public feeds** for the CSM crate and RLC: `/public/crate.sqf`, `/public/loadouts.json`, `/public/rlc.txt`, `/public/stores.json`, `/public/version`. The crate script [arma/cefo_crate.sqf](arma/cefo_crate.sqf) turns the crate feed into ACE actions on the crate.

## Who may change what

- Admins: `ADMIN_EMAILS` in the server's environment. They add editors and switch the sheet.
- Editors (the Sergeant Majors): added by an admin in the page, by Google account, for all tabs or chosen tabs.
- Everyone else reads and copies; with Google sign-in they keep their own loadouts.

Sign-in uses the same Google OAuth client as the JAC cockpit (`GOOGLE_CLIENT_ID`). Add the hub's address to that client's *Authorized JavaScript origins*. Writing a column into the sheet needs the Google Sheets API enabled in that Cloud project (the cockpit's "Write to sheet" needs the same).

Slots are keyed by tab id, unit and role, so the loadouts carry over when the admin switches from the test copy to the real sheet (a copy keeps the tab ids) and when columns move.

## Run locally

```bash
python3 -m venv .venv && .venv/bin/pip install -r server/requirements.txt
SESSION_SECRET=dev COOKIE_SECURE=0 DEV_LOGIN=1 ADMIN_EMAILS=dev@localhost .venv/bin/uvicorn server.app:app --port 8090
```

Open http://localhost:8090/auth/dev?email=dev@localhost to act as an admin, then http://localhost:8090/. `DEV_LOGIN` must never be set on the server. Tests: `.venv/bin/pip install -r requirements-dev.txt && .venv/bin/python -m pytest -q`.

## Deploy

On the server, as root, once: put [deploy/install.sh](deploy/install.sh) there (the repo is private, so copy it over or paste it into a file), then

```bash
DOMAIN=cefo.212-132-114-220.sslip.io bash install.sh
```

It installs Python and Caddy, makes a read-only deploy key for the private repo (it prints it once: add it under the repo's Settings › Deploy keys, run again), clones to `/opt/cefo-hub`, writes `/etc/cefo-hub.env` (session secret generated, Google client taken from `/etc/jac-cockpit.env` if the cockpit runs there), starts `cefo-hub` on port 8090 and adds the domain to Caddy. Set `ADMIN_EMAILS` in `/etc/cefo-hub.env`, then `systemctl restart cefo-hub`.

Updates: `cefo-hub-update.timer` pulls `main` every 2 minutes and restarts when it changed. A push to `main` is live within two minutes.
