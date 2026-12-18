/* JAC Cockpit desktop app.
   - The cockpit window shows the cockpit server's page: everything the web version does, always the deployed version.
   - The forum window is a small browser with its own lasting session: the member logs in to the forum there once.
   - With that login the app reads and posts on the forum for the member (forum.js), and signs them in to the
     cockpit with a code it puts into their forum signature for a moment. The page asks through window.jacNative. */
'use strict';
const { app, BaseWindow, BrowserWindow, WebContentsView, Menu, dialog, ipcMain, session, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const forum = require('./forum');

const CFG_FILE = () => path.join(app.getPath('userData'), 'config.json');
const DEFAULT_SERVER = 'https://jac-cockpit.davidreineke.de';
let cfg = { server: DEFAULT_SERVER };
let cockpit = null, setupWin = null, fw = null;   // fw: {win, bar, page}

function loadCfg() {
  try { cfg = { ...cfg, ...JSON.parse(fs.readFileSync(CFG_FILE(), 'utf8')) }; } catch (e) { /* first start */ }
  if (process.env.JAC_COCKPIT_URL) cfg.server = process.env.JAC_COCKPIT_URL;
}
function saveCfg() { fs.mkdirSync(path.dirname(CFG_FILE()), { recursive: true }); fs.writeFileSync(CFG_FILE(), JSON.stringify(cfg, null, 2)); }
const serverOrigin = () => { try { return new URL(cfg.server).origin; } catch (e) { return ''; } };
function cleanServer(v) {
  const u = new URL(String(v || '').trim());
  const local = ['localhost', '127.0.0.1'].includes(u.hostname);
  if (u.protocol !== 'https:' && !(local && u.protocol === 'http:')) throw new Error('The address must start with https://');
  return u.origin;
}

/* Google refuses sign-in in browsers that call themselves Electron: show the plain Chrome user agent */
const chromeUA = ua => ua.replace(/\s(Electron|jac-cockpit|JACCockpit)\/\S+/gi, '');

const isForum = u => { try { const x = new URL(u); return x.protocol === 'https:' && (x.host === forum.HOST || x.host === 'www.' + forum.HOST); } catch (e) { return false; } };
const isServer = u => { try { return !!serverOrigin() && new URL(u).origin === serverOrigin(); } catch (e) { return false; } };
const isGoogleAuth = u => { try { return ['accounts.google.com'].includes(new URL(u).host); } catch (e) { return false; } };
const external = u => { if (/^(https?|mailto):/i.test(u)) shell.openExternal(u); };

/* ---------- cockpit window ---------- */
function openCockpit() {
  if (!cfg.server) return openSetup();
  if (cockpit && !cockpit.isDestroyed()) { cockpit.loadURL(cfg.server + '/'); cockpit.focus(); return; }
  cockpit = new BrowserWindow({
    width: 1360, height: 900, minWidth: 720, minHeight: 500, title: 'JAC Cockpit', show: false, backgroundColor: '#111418',
    webPreferences: { preload: path.join(__dirname, 'preload-cockpit.js'), partition: 'persist:cockpit', contextIsolation: true, sandbox: true },
  });
  const wc = cockpit.webContents;
  wc.setWindowOpenHandler(({ url }) => {
    if (isForum(url)) { openForum(url); return { action: 'deny' }; }
    if (isGoogleAuth(url)) return { action: 'allow', overrideBrowserWindowOptions: { width: 520, height: 680, parent: cockpit, autoHideMenuBar: true } };
    if (isServer(url)) return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true } };  // receipt images
    external(url); return { action: 'deny' };
  });
  wc.on('will-navigate', (e, url) => { if (!isServer(url)) { e.preventDefault(); isForum(url) ? openForum(url) : external(url); } });
  wc.on('did-fail-load', (_e, code, desc, url, main) => {
    if (main && code !== -3) cockpit.loadFile(path.join(__dirname, 'ui', 'offline.html'), { query: { server: cfg.server, error: desc } });
  });
  cockpit.once('ready-to-show', () => cockpit.show());
  cockpit.on('closed', () => { cockpit = null; });
  cockpit.loadURL(cfg.server + '/');
}

/* ---------- setup: the cockpit server's address ---------- */
function openSetup() {
  if (setupWin && !setupWin.isDestroyed()) return setupWin.focus();
  setupWin = new BrowserWindow({ width: 560, height: 420, resizable: false, title: 'JAC Cockpit setup', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload-ui.js'), contextIsolation: true, sandbox: true } });
  setupWin.on('closed', () => { setupWin = null; });
  setupWin.loadFile(path.join(__dirname, 'ui', 'setup.html'));
}

/* ---------- forum window: toolbar on top, the forum below ---------- */
const BAR = 44;
function layoutForum() {
  if (!fw) return;
  const [w, h] = fw.win.getContentSize();
  fw.bar.setBounds({ x: 0, y: 0, width: w, height: BAR });
  fw.page.setBounds({ x: 0, y: BAR, width: w, height: Math.max(0, h - BAR) });
}
function barState() {
  if (!fw) return;
  const pc = fw.page.webContents, h = pc.navigationHistory;
  forum.status().then(st => {
    if (fw) fw.bar.webContents.send('bar:state', { url: pc.getURL(), back: h ? h.canGoBack() : pc.canGoBack(), fwd: h ? h.canGoForward() : pc.canGoForward(), loading: pc.isLoading(), forum: st });
  }).catch(() => {});
}
function openForum(url) {
  const target = url && isForum(url) ? url : forum.FORUM + '/';
  if (fw) { fw.page.webContents.loadURL(target); fw.win.show(); fw.win.focus(); return; }
  const win = new BaseWindow({ width: 1180, height: 860, minWidth: 600, minHeight: 400, title: 'Forum – JAC Cockpit', backgroundColor: '#ffffff' });
  const bar = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'preload-ui.js'), contextIsolation: true, sandbox: true } });
  const page = new WebContentsView({ webPreferences: { partition: forum.PARTITION, contextIsolation: true, sandbox: true } });
  win.contentView.addChildView(page); win.contentView.addChildView(bar);
  fw = { win, bar, page };
  layoutForum();
  win.on('resize', layoutForum);
  win.on('closed', () => { fw = null; });
  const pc = page.webContents;
  pc.setWindowOpenHandler(({ url: u }) => { if (isForum(u)) pc.loadURL(u); else if (isServer(u) && cockpit) cockpit.focus(); else external(u); return { action: 'deny' }; });
  pc.on('will-navigate', (e, u) => { if (!isForum(u) && !/^about:/.test(u)) { e.preventDefault(); external(u); } });
  ['did-navigate', 'did-navigate-in-page', 'did-start-loading', 'did-stop-loading'].forEach(ev => pc.on(ev, barState));
  pc.on('page-title-updated', (_e, t) => win.setTitle(`${t} – JAC Cockpit`));
  bar.webContents.loadFile(path.join(__dirname, 'ui', 'toolbar.html'));
  bar.webContents.on('did-finish-load', barState);
  pc.loadURL(target);
}

/* ---------- the page's bridge: only the cockpit page of the configured server may use it ---------- */
function fromCockpit(e) {
  const f = e.senderFrame;
  if (!cockpit || e.sender !== cockpit.webContents || !f || !isServer(f.url)) throw new Error('Not allowed from this page');
}
const handle = (name, fn) => ipcMain.handle(name, async (e, ...a) => { fromCockpit(e); return fn(...a); });

async function confirmPost(what, subject, message) {
  const r = await dialog.showMessageBox(cockpit, {
    type: 'question', buttons: ['Post', 'Cancel'], defaultId: 0, cancelId: 1, title: 'Post on the forum', message: what,
    detail: `${subject ? subject + '\n\n' : ''}${String(message).slice(0, 1200)}${String(message).length > 1200 ? '\n…' : ''}`,
  });
  if (r.response !== 0) throw new Error('Cancelled');
}

handle('forum:status', () => forum.status());
/* opening windows is harmless: also from the app's own offline page in the cockpit window */
const fromCockpitWindow = e => { if (!cockpit || e.sender !== cockpit.webContents) throw new Error('Not allowed'); };
ipcMain.handle('forum:open', (e, url) => { fromCockpitWindow(e); openForum(url); return true; });
ipcMain.handle('app:setup', e => { fromCockpitWindow(e); openSetup(); return true; });
handle('forum:get', p => forum.get(p));
handle('forum:threads', fid => forum.threads(fid));
handle('forum:newThread', async (fid, subject, message) => { await confirmPost('Post this as a new thread under your forum account?', subject, message); return forum.newThread(fid, subject, message); });
handle('forum:reply', async (tid, message) => { await confirmPost('Post this reply under your forum account?', '', message); return forum.reply(tid, message); });
handle('forum:putCode', code => forum.putCode(code));
handle('forum:restore', () => forum.restoreSignature());

/* toolbar and setup windows (local files) */
const fromLocal = e => { if (!/^file:/.test(e.senderFrame?.url || '')) throw new Error('Not allowed'); };
ipcMain.handle('bar:nav', (e, cmd, arg) => {
  fromLocal(e); if (!fw) return;
  const pc = fw.page.webContents, h = pc.navigationHistory;
  if (cmd === 'back') h ? h.goBack() : pc.goBack();
  else if (cmd === 'fwd') h ? h.goForward() : pc.goForward();
  else if (cmd === 'reload') pc.reload();
  else if (cmd === 'home') pc.loadURL(forum.FORUM + '/');
  else if (cmd === 'login') pc.loadURL(forum.FORUM + '/member.php?action=login');
  else if (cmd === 'external') shell.openExternal(pc.getURL());
  else if (cmd === 'cockpit') cockpit ? cockpit.focus() : openCockpit();
  else if (cmd === 'go' && arg) { try { const u = forum.forumUrl(arg).href; pc.loadURL(u); } catch (err) { /* only forum addresses */ } }
  else if (cmd === 'logout') forum.logout().then(() => pc.loadURL(forum.FORUM + '/'));
});
ipcMain.handle('setup:get', e => { fromLocal(e); return { server: cfg.server }; });
ipcMain.handle('setup:save', (e, v) => {
  fromLocal(e); cfg.server = cleanServer(v); saveCfg();
  if (setupWin) setupWin.close();
  openCockpit(); return true;
});

/* The forum login changed (logged in or out): the cockpit page and the toolbar hear of it */
let changeT = null;
function watchForumCookies() {
  forum.ses().cookies.on('changed', (_e, c) => {
    if (c.name !== 'mybbuser') return;
    clearTimeout(changeT);
    changeT = setTimeout(() => { barState(); if (cockpit && !cockpit.isDestroyed()) cockpit.webContents.send('forum:changed'); }, 400);
  });
}

function buildMenu() {
  const mac = process.platform === 'darwin';
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(mac ? [{ role: 'appMenu' }] : []),
    { label: 'Cockpit', submenu: [
      { label: 'Reload', accelerator: 'CmdOrCtrl+R', click: () => cockpit && cockpit.webContents.reload() },
      { label: 'Forum window', accelerator: 'CmdOrCtrl+Shift+F', click: () => openForum() },
      { type: 'separator' },
      { label: 'Cockpit server address…', click: openSetup },
      { label: 'Open the cockpit in the browser', click: () => cfg.server && shell.openExternal(cfg.server) },
      { type: 'separator' },
      mac ? { role: 'close' } : { role: 'quit' },
    ] },
    { role: 'editMenu' },
    { label: 'View', submenu: [{ role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }, { type: 'separator' }, { role: 'togglefullscreen' }, { role: 'toggleDevTools' }] },
  ]));
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { const w = cockpit || setupWin; if (w) { if (w.isMinimized()) w.restore(); w.focus(); } });
  app.whenReady().then(() => {
    loadCfg();
    forum.setPendingDir(app.getPath('userData'));
    for (const p of ['persist:cockpit', forum.PARTITION]) { const s = session.fromPartition(p); s.setUserAgent(chromeUA(s.getUserAgent())); }
    buildMenu();
    watchForumCookies();
    forum.restoreSignature().catch(() => {});   // a sign-in interrupted before the code came out again
    openCockpit();
    app.on('activate', () => { if (!cockpit) openCockpit(); });
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}
