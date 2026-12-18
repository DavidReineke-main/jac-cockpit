# JAC Admin Cockpit

One place for the admin of Joint Aviation Command (4th Infantry Brigade, Arma 3): who is in which flight, who needs which course, what is still open after each op night, and what the next night needs.

- **GitHub Pages** shows the public ORBAT: https://davidreineke-main.github.io/jac-cockpit/
- **The cockpit server** adds sign-in and everything else. Members see and change what their post in the JAC ORBAT allows.

The Google Sheets stay the source of truth. The server reads them, members never edit data twice.

## Views

| View | What it shows |
|---|---|
| ORBAT (public) | Squadrons and flights, course progress towards the next rank, open posts, who can be promoted |
| Admin | Deployment cycle, op-night board, tasks for your post, fill-ins, unit roster changes |
| Night prep | No. 18 Flight IC jobs as sub-tabs (the 662 Night IC, i.e. the CPG of the night, and the ALIC JTAC of the night get Staffing and Checklists only): **Staffing** for the No. 18 flight, 662 and ALIC (crews, autosave, mission summary for Discord), **Logistics** (orders for the night, receipt creator, order limit check), **Reports** (patrol or training report, reinsert reports), **Checklists** |
| CEFO (public) | A role's column of a CEFO tab (JAC & 3 MED by default, the other CEFO tabs in a small select) matched to Arma classes; pick options, untick lines, copy an ACE arsenal import. Role preselected from your ORBAT post |
| Stores (public) | A vehicle's column of a Stores tab (JAC & 3 MED STORES by default) matched the same way; untick lines, copy an SQF script that fills the vehicle (ZEN Execute Code on the vehicle, or Local Exec in the debug console while looking at it). Crates, mortar rounds and other non-inventory lines are listed to load by hand |
| Advertising | Only for its team (Team tab, whatever the ORBAT post): where the recruiting adverts are posted, what each place allows (n posts in d days), the schedule of the next four weeks with advert and person per date, and the log. A due post is a task in Needs you until it is logged; logging starts the timer for the next |
| Setup | Tabs Cycle, Duties, Access, CEFO, Stores. CEFO and Stores open on the change request: pick the role or vehicle (the Chinook first), change counts, leave lines out, add items, and copy the sheet's column exactly as it stands (empty rows too) with only the changes coloured. Matching, identifiers, presets, helmets and the rest sit in folds that open only when something needs a decision |

The Stores change request starts from the RLC preset of the vehicle (the Chinook): the preset's items against the sheet's column, as changes; where it differs from the master the deviations show as changes.

Change request sheet (HQ roles): the "Create sheet" button makes a Drive copy of the master sheet in the HQ folder (searched once in the person's Drive, remembered per HQ in the browser) and puts a copy of the role/vehicle column beside the original with only the changes coloured. With a recent "Change request" sheet in that folder, "Add beside the original" adds the new column there. Runs in the browser with the person's own Google account (scope `drive`; the Drive API and Sheets API must be enabled in the Google Cloud project of `GOOGLE_CLIENT_ID`, the scope allowed on the consent screen).

## What it takes off the ICs

- **Mission summary** written from the staffing, with comms plan, crew, fill-ins and, if there are any, the logistics orders due that night. Copying it for Discord ticks the staffing in the checklist.
- **Needs you** says what to do, where, and how, colour-coded by deadline.
- **Courses**: rank requirements per rank in the member sheet, who is missing a course, and a course post with the sign-up form link, opened as a new forum thread with query parameters.
- **Staffing** saves as you type, suggests JAC members but takes any name, extra positions such as Shadow or WSOp, and can start from last week's crew.
- **Fill-ins** are spotted from the staffing and listed with a reminder to log them.
- **Receipts** are filled from the order in Requested Logistics (shipper, consignee, grid, pieces, type, weight, size, ETA), saved as an image for Lightshot, with the forum reply ready to paste.
- **Order limit check**: paste the company request, get the decision text with every category over its limit.
- **Forms**: fill-ins and casualty/reinsert reports are checked against their response sheets. Members with a command post can send an entry to the Google Form from the cockpit ("Log for me", "Report for me"). A confirmation shows the values first, the server validates them and records what it sent.
- **Logistics sheet**: "Write to sheet" in the receipt creator fills the order's row (matched by reference, next free PALADIN number suggested) using the signed-in Google account, so the sheet's own edit rights apply. Needs the Google Sheets API enabled in the Cloud project. "Host image here" stores the receipt image on the server for the forum.
- **Patrol and training reports** are drafted from the staffing and the reinsert numbers.
- **Checks** the 2ICs and JAC HQ used to do by hand: Unit Attendance filled in for every night, entries made before a night, reinsert reports per callsign, ORBAT 2.0 out of line with the course tracker, logistics orders still open after their ETA.

## Rules the cockpit encodes

- **Courses per rank**: SOP Section 09, 9-7 Joint Aviation Command Ranks.
- **Direct promotion** only below NCO and without a post: SuT to A/SAcr to SAcr, Off Cdt to Plt Off, SuT to AS2 to AS1. Posts (Fg Off as Flight IC, FSAcr as Flight 2IC, MAcr as Squadron 2IC, the 662 and ALIC IC and 2IC ranks) only through an advertised vacancy and a promotion board.
- **Unit Attendance** within 48 hours of every night, in addition to the forum tracker.
- **Reinsert reports** on operation nights, one per crewed callsign. Each Flight IC decides whether they or their 2IC makes sure.
- **Deployment cycle**: operation, admin week(s), usually four weeks of PDT, admin, next operation, kept as a list of blocks so admin weeks can move.

## Sign-in

Google sign-in, then once a forum link: pick yourself from the ORBAT, put a one-time code into your forum signature, the server finds it on your public profile. No forum password is entered anywhere. Details in [docs/DEPLOY.md](docs/DEPLOY.md).

In the desktop app the member can instead sign in with the forum alone (`/auth/forum/signin/start` and `/check`): the app puts the code into the signature and takes it out again.

## Desktop app

[native/](native/README.md): the cockpit as a Windows, macOS and Linux app. It shows the server's page (everything the web version does) and has a Forum window in which the member logs in to the forum once. With that login the app signs them in, posts reports and course threads directly, and reads the patrol report and LOA forums into Admin.

## Run

```bash
python3 -m venv .venv && .venv/bin/pip install -r server/requirements.txt
SESSION_SECRET=dev COOKIE_SECURE=0 DEV_LOGIN=1 .venv/bin/uvicorn server.app:app --port 8080
```

On macOS the system `python3` is 3.9, too old for the dev requirements (pytest 9): use Homebrew's, `brew install python@3.13 node`, and create the venv with `python3.13 -m venv .venv`.

Open http://localhost:8080/auth/dev?uid=4792 to act as a forum user, then http://localhost:8080/. Deployment on a VPS: [docs/DEPLOY.md](docs/DEPLOY.md). How the code is laid out, and the tests: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

```bash
.venv/bin/pip install -r server/requirements-dev.txt && .venv/bin/pytest -q
```

## CEFO and Stores matching

`/api/cefo?tab=<gid>` and `/api/stores?tab=<gid>` read the tabs of the CEFO spreadsheet (tab list from its htmlview, names with CEFO or STORES; the MASTER sheet is ignored). Every line is matched against `arsenal/catalog.json` (built by `tools/build_arsenal.py`, rebuilt automatically when the mod repo changes): first the rules in `arsenal/cefo-aliases.json` (`match` regex, `pick` classes, optional `like`, `with`, `personal`, `note`, `skip` for crates and other non-inventory lines), else by display name, preferring our own mods' classes. Add a rule there when a line comes out as "Matched by name, check it" or "Not found".

Setup, tab Arsenal matching (`#setup-arsenal`, `/api/arsenal/review`): every line across all CEFO and Stores tabs the matcher is unsure about (a rule marked `"unsure": true`, a class missing from the arsenal, a match by similar words, one name with several classes; "Choose: A or B" lines stay a choice for the player). A class picked there, or "not an inventory item", is stored as a `setting` entry `cefofix|<hash of the line>` and applied to `/api/cefo` and `/api/stores` for everyone; Undo stores null. Squadron HQs and JAC HQ may always fix; JAC HQ decides who else may (`setting` `cefoaccess`, a list of forum ids); the server checks both. With "view as" the page follows the viewed post. The same people get "change" and the arsenal search on the Stores and CEFO pages; everyone else picks only among the options of a line.

Stores page, RLC presets: copies every vehicle of all stores tabs, with the user's picks, in the import format of the Ratworks Royal Logistics Corps store (`RLC-presets!^name!class!amount!…`). Its import replaces all of the player's saved RLC presets.

## Not built yet

- The forum attendance tracker read into the cockpit (the desktop app reads the patrol report and LOA forums with the member's own login).
- Google service account, so the sheets can stop being shared by link.
- Training objectives for PDT, with the next PDT.

The interface was cleaned up with the [unslop](https://github.com/heydamir/unslop) method by Damir Sokolovsky (CC BY 4.0).

## Receipts and night assignments
- Logistics: list of current orders, "Make new receipt" opens a two-step flow (details, then the receipt as an image hosted here plus the ready forum reply). The label copies the Receipt tab of the logistics sheet. Nothing is written to the sheet.
- Night prep: the Flight IC sets per flight, under Setup, Flight settings, which post (Flight IC or Flight 2IC) handles each part (staffing, logistics, report, casualty and reinsert, checklists), stored as setting `duty|<unit>`. The IC sees all parts, the 2IC only theirs; delegated parts show up as tasks in Admin. Casualty and reinsert entries are sent inline to the Google Form.

## Staffing: positions by rank, Night IC and 2IC

Setup, Positions by rank (`setting` `posranks|18|662|ALIC`, set by the squadron HQ): which ranks may be put in a position of the staffing, fill-ins too. The page only offers those names and refuses others; the server rejects a staffing that breaks it (422). Positions added by hand are free; names outside the ORBAT have no rank and pass.

No. 18 staffing names a Night IC and a Night 2IC (`ic`, `ic2` in the staffing entry). For that night only they hold that post for its admin: checklists, report, casualty and reinsert (MERT), receipts, sending forms for that date. Not the staffing, not any setting. The server adds a role `act:<flight>:<date>` from the staffing of the last 10 and next 21 days.

Access by rank: Night prep is split into its parts. MERT and reinsert ticked for SAcr or A/SAcr gives them that part in their own flight (page and server).

