# JAC Cockpit desktop app

The cockpit as a desktop app (Windows, macOS, Linux), built with Electron. It shows the cockpit server's page, so it can do everything the web version does and is always the deployed version. On top of that it has its own **Forum window**: a small browser with a lasting session in which the member logs in to the forum once. With that login the app works on the forum for the member, with their own forum rights:

| | In the browser | In the app |
|---|---|---|
| Sign-in | Google, then once a code put into the forum signature by hand | **Sign in with the forum**: the app puts the one-time code into the signature, the server checks it, the app takes it out again. No Google account needed. A Google account can be linked the same way ("Link automatically") |
| Patrol / training report, course post | Opens a new forum thread with the text in the address (cut off after 3500 characters) | **Post on the forum**: posts the thread directly, any length, after a confirmation that shows the text |
| Patrol reports, LOAs | Not read ("needs the forum reading account") | Admin, Op nights, **On the forum**: the latest threads of the patrol, training and LOA forums, and per past night whether its report is on the forum |
| Forum links | New browser tab | The Forum window, logged in |

The forum password is typed only into the forum's own login page in the Forum window. The cookies stay in the app; the cockpit page only gets results (thread lists, the address of a new thread), and only the cockpit page of the configured server may ask. Posting asks first, every time.

## Run from source

```bash
cd native
npm install
npm start
```

The app opens `https://jac-cockpit.davidreineke.de` by default (`DEFAULT_SERVER` in `main.js`); the address is stored in the app's settings once changed; change it under Cockpit, Cockpit server address. `JAC_COCKPIT_URL=http://localhost:8080 npm start` runs it against a local server (see the main README).

## Build installers

```bash
npm run dist          # for the system you are on
npm run dist:win      # Windows installer (NSIS)
npm run dist:mac      # macOS dmg (on a Mac)
npm run dist:linux    # AppImage
```

The installers land in `native/dist/`. The GitHub workflow "Desktop app" builds all three on every push to `main` that changes `native/`, on demand (Actions, Run workflow) or for a tag `app-v*`, and publishes them as the release "JAC Cockpit desktop <version>" (version from `package.json`: raise it for a new release, the same version is replaced). Page changes need no new app: the app always shows the server's page. They are not code-signed: Windows SmartScreen and macOS Gatekeeper warn on first start (Windows: More info, Run anyway; macOS: right click, Open).

### Building on a Mac

Needs Node 20+ (`brew install node`). No Apple developer account is needed:

```bash
cd native
npm ci
npm run check
npm run dist:mac      # native/dist/JAC Cockpit-<version>-<arch>.dmg (arm64 on Apple silicon, x64 on Intel)
```

The build is unsigned (electron-builder skips signing when no identity exists). To start the unpacked app without the dmg: `JAC_COCKPIT_URL=http://localhost:8080 "dist/mac-arm64/JAC Cockpit.app/Contents/MacOS/JAC Cockpit"`. To run an unsigned app that was downloaded, remove the quarantine flag: `xattr -dr com.apple.quarantine "/Applications/JAC Cockpit.app"`.

## Files

| File | What it does |
|---|---|
| `main.js` | Windows (cockpit, Forum window with toolbar, setup), where links go (forum to the Forum window, Google sign-in in a popup, everything else to the browser), the bridge's IPC with its origin check, the confirmation before posting |
| `forum.js` | The forum as the logged-in member: read a page, a forum's threads, new thread, reply, the sign-in code in the signature (the original is kept on disk until it is back) |
| `mybb.js` | Reading MyBB pages (post key, signature, errors, thread lists), pure functions, tested by `node test-mybb.js` |
| `preload-cockpit.js` | `window.jacNative` for the cockpit page |
| `preload-ui.js`, `ui/` | The Forum window's toolbar, the setup and the offline page |

The page side is `static/js/native.js`: in a browser `window.jacNative` is missing and nothing of it shows.

## Limits

- Google sign-in inside the app depends on Google accepting the embedded browser. If it refuses, sign in with the forum.
- The forum readers follow MyBB 1.8's standard templates. If the forum's theme names things differently, thread lists come out empty: adjust `mybb.js`.
- The attendance tracker (`attendance.php`) opens in the Forum window; it is not read into the cockpit yet. `jacNative.forum.get(path)` gives the page any forum page as the member sees it, for when that is built.
