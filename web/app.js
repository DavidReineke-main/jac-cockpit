/* CEFO Hub — one page, hash routes:
   #/            the sheet's tabs and slots
   #/slot/KEY    a slot: sheet column vs loadout, copy, history; editors paste a new arsenal export here
   #/changes     what changed, newest first
   #/mine        my loadouts; #/build/KEY (from a slot) and #/build/mine/ID
   #/labels      what a class is called in the CEFO (editors)
   #/feeds       public links for the CSM crate and RLC
   #/admin       editors and the sheet (admins) */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const app = $('#app');
const ST = {cfg: null, me: {signed_in: false}, tabs: null, tab: localStorage.getItem('cefo.tab') || '', slot: {}, names: {}};

async function api(path, opt = {}) {
  const o = {...opt, headers: {'Content-Type': 'application/json', ...(opt.headers || {})}};
  if (o.body && typeof o.body !== 'string') o.body = JSON.stringify(o.body);
  const r = await fetch(path, o);
  const t = await r.text();
  let d; try { d = t ? JSON.parse(t) : null } catch { d = t }
  if (!r.ok) throw new Error((d && d.detail) || r.statusText || ('HTTP ' + r.status));
  return d;
}
function toast(msg, err) { const t = $('#toast'); t.textContent = msg; t.className = 'on' + (err ? ' err' : ''); clearTimeout(toast.t); toast.t = setTimeout(() => t.className = '', 2600) }
async function copy(text, what) {
  try { await navigator.clipboard.writeText(text) } catch {
    const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove() }
  toast((what || 'Copied') + ' — in the clipboard');
}
const when = ts => { if (!ts) return ''; const d = new Date(ts); return d.toLocaleDateString(undefined, {day: '2-digit', month: 'short', year: 'numeric'}) + ' ' + d.toLocaleTimeString(undefined, {hour: '2-digit', minute: '2-digit'}) };
const qtyTxt = (q, l) => (q ? q + 'x ' : '') + l;

/* ---------- sign-in ---------- */
function renderWho() {
  const me = ST.me, w = $('#who');
  document.body.classList.toggle('editor', !!me.editor);
  document.body.classList.toggle('admin', !!me.admin);
  if (me.signed_in) {
    w.innerHTML = `<span>${esc(me.name || me.email)}${me.admin ? ' · admin' : me.editor ? ' · editor' : ''}</span><button class="btn small" id="out">Sign out</button>`;
    $('#out').onclick = async () => { await api('/auth/logout', {method: 'POST'}); location.reload() };
  } else {
    w.innerHTML = '<div id="gbtn"></div>';
    const go = () => {
      if (!window.google?.accounts?.id || !ST.cfg?.google_client_id) return setTimeout(go, 300);
      google.accounts.id.initialize({client_id: ST.cfg.google_client_id, callback: async r => {
        try { ST.me = await api('/auth/google', {method: 'POST', body: {credential: r.credential}}); renderWho(); route() } catch (e) { toast(e.message, 1) } }});
      google.accounts.id.renderButton($('#gbtn'), {theme: 'filled_black', size: 'medium', text: 'signin'});
    };
    if (ST.cfg?.google_client_id) go(); else w.innerHTML = '<span class="muted small">Sign-in not configured</span>';
  }
}

/* ---------- overview ---------- */
async function loadTabs(force) {
  if (!ST.tabs || force) ST.tabs = await api('/api/tabs' + (force ? '?force=1' : ''));
  return ST.tabs;
}
function statusPill(s) {
  if (!s.set) return '<span class="pill no">No loadout yet</span>';
  if (s.sheet_diff) return `<span class="pill warn">Sheet differs · ${s.sheet_diff}</span>`;
  return '<span class="pill ok">Loadout ready</span>';
}
async function viewHome() {
  const d = await loadTabs();
  const tabs = d.tabs;
  if (!tabs.length) return app.innerHTML = '<p class="empty">No CEFO or STORES tabs found in the sheet.</p>';
  let t = tabs.find(x => x.gid === ST.tab) || tabs.find(x => x.kind === 'cefo') || tabs[0];
  ST.tab = t.gid; localStorage.setItem('cefo.tab', t.gid);
  const chip = x => `<button class="chip${x.gid === t.gid ? ' on' : ''}" data-gid="${x.gid}">${esc(x.name.trim())}<small>${x.slots.filter(s => s.status.set).length}/${x.slots.length}</small></button>`;
  const units = [];
  t.slots.forEach(s => { let u = units.find(x => x.unit === s.unit); if (!u) units.push(u = {unit: s.unit, slots: []}); u.slots.push(s) });
  const info = t.info.map(r => r.filter(Boolean).join('  ')).join('\n');
  app.innerHTML = `<h1>CEFO loadouts</h1>
    <p class="sub">From the CEFO sheet, read ${esc(when(d.read))}. Pick a role, copy it for ACE Arsenal › Import, or build your own from it.</p>
    <h3>CEFO</h3><div class="chips">${tabs.filter(x => x.kind === 'cefo').map(chip).join('')}</div>
    <h3>Vehicle stores</h3><div class="chips">${tabs.filter(x => x.kind === 'stores').map(chip).join('')}</div>
    ${info ? `<details class="info"><summary>Important information, notes and changelog of ${esc(t.name.trim())}</summary><div class="txt">${esc(info)}</div></details>` : ''}
    ${ST.me.editor ? '<p class="row"><button class="btn small" id="reread">Read the sheet again</button></p>' : ''}
    ${units.map(u => `<h2>${esc(u.unit || t.name.trim())}</h2><div class="grid">${u.slots.map(s => `
      <a class="card" href="#/slot/${encodeURIComponent(s.key)}"><div class="unit">${esc(s.unit)} · column ${esc(s.col)}</div>
      <div class="role">${esc(s.role)}</div>${statusPill(s.status)}
      ${s.status.set ? `<div class="muted small" style="margin-top:6px">${esc(s.status.by)}, ${esc(when(s.status.ts))}</div>` : ''}</a>`).join('')}</div>`).join('')}`;
  app.querySelectorAll('.chip').forEach(b => b.onclick = () => { ST.tab = b.dataset.gid; viewHome() });
  const rr = $('#reread'); if (rr) rr.onclick = async () => { rr.disabled = true; await loadTabs(true); toast('Sheet read again'); viewHome() };
}

/* ---------- a slot ---------- */
function linesList(lines, marks) {
  // marks: label key -> {kind, was}
  return `<ul class="lines">${lines.map(l => {
    if (!l.label) return '<li class="blank"></li>';
    const m = marks?.[l.label.toLowerCase().replace(/\s+/g, ' ').trim()];
    return `<li class="${m ? m.kind : ''}"><span class="q">${l.qty ? l.qty + 'x' : ''}</span><span>${esc(l.label)}</span>${m?.kind === 'chg' ? `<span class="was">sheet: ${m.was ?? '–'}x</span>` : ''}</li>`;
  }).join('')}</ul>`;
}
const lk = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
function diffList(diff, by = 'label') {
  if (!diff.length) return '<p class="muted small">No change.</p>';
  return `<ul class="diff">${diff.map(x => {
    const name = by === 'label' ? esc(x.label) : `${esc(x.label || x.c)} <span class="m">${x.label && x.label !== x.c ? esc(x.c) : ''}</span>`;
    const n = by === 'label' ? x.qty : x.n;
    return x.kind === 'add' ? `<li class="add">+ ${n ? n + 'x ' : ''}${name}</li>` :
      x.kind === 'del' ? `<li class="del">− ${n ? n + 'x ' : ''}${name}</li>` :
      `<li class="chg">~ ${n}x ${name} <span class="m">was ${x.was ?? '–'}x</span></li>`;
  }).join('')}</ul>`;
}

// a first version lists every item: folded, the rest open
const itemDiff = d => d.length && d.every(x => x.kind === 'add') && d.length > 6
  ? `<details><summary class="small">First loadout, ${d.length} items</summary>${diffList(d, 'item')}</details>` : diffList(d, 'item');

async function viewSlot(key) {
  const d = await api('/api/slot/' + encodeURIComponent(key));
  ST.slot[key] = d;
  const s = d.slot, cur = d.current, cefo = s.kind === 'cefo';
  const sheetLines = s.lines;
  // the sheet column, marked where the loadout differs: del = only in the sheet, chg = other count
  const marksSheet = {}, marksLo = {};
  (cur?.sheet_diff || []).forEach(x => { if (x.kind === 'del') marksSheet[lk(x.label)] = {kind: 'del'}; else if (x.kind === 'add') marksLo[lk(x.label)] = {kind: 'add'}; else marksLo[lk(x.label)] = {kind: 'chg', was: x.was} });
  app.innerHTML = `<p class="muted small"><a href="#/">${esc(s.tab.trim())}</a> · ${esc(s.unit)} · column ${esc(s.col)}</p>
    <h1>${esc(s.role)}</h1>
    <div class="row" style="margin:12px 0 18px">${cur ? (cefo ?
      `<button class="btn pri" id="cpy">Copy for ACE Arsenal</button><a class="btn" href="#/build/${encodeURIComponent(key)}">Build my own from it</a>` :
      `<button class="btn pri" id="cpyrlc">Copy RLC preset</button><button class="btn" id="cpysqf">Copy fill script (SQF)</button>`) :
      '<span class="pill no">The Sergeant Major has not set a loadout for this slot yet</span>'}
      ${cur ? `<span class="muted small">Updated ${esc(when(cur.ts))} by ${esc(cur.name || cur.email)}</span>` : ''}</div>
    ${cur && cefo ? '<p class="muted small">In game: open the ACE Arsenal, press Import. It reads the clipboard.</p>' : ''}
    ${cur && !cefo ? '<p class="muted small">RLC: Presets › Import reads the clipboard (and replaces your presets with this one; the <a href="#/feeds">Crate &amp; RLC</a> page has all vehicles at once). The fill script: Zeus › Execute Code on the vehicle, or the debug console while looking at it.</p>' : ''}
    <div class="cols">
      <div class="panel"><h3 style="margin-top:0">CEFO sheet</h3>${linesList(sheetLines, marksSheet)}</div>
      <div class="panel"><h3 style="margin-top:0">${cefo ? 'Loadout' : 'Vehicle contents'}</h3>
        ${cur ? linesList(cur.lines, marksLo) + (cur.sheet_diff.length ? `<div class="legend"><span class="a">not in the sheet</span><span class="c">other count</span><span class="d">only in the sheet</span></div>
          <p class="small warn">The sheet column differs in ${cur.sheet_diff.length} line(s).${d.can_edit ? ' Copy the column below into the sheet, or write it there.' : ''}</p>` : '<p class="small ok">The sheet column matches the loadout.</p>') : '<p class="muted">Nothing stored yet.</p>'}
        ${cur ? `<details><summary class="muted small">Classes</summary><ul class="lines">${cur.items.map(i => `<li><span class="q">${i.n}x</span><span>${esc(i.label)}</span><span class="cls">${esc(i.c)}</span></li>`).join('')}</ul></details>` : ''}
      </div>
    </div>
    ${d.can_edit ? editorPanel(s, cur) : ''}
    <h2>History</h2>
    <div class="feed">${d.history.length ? d.history.map(v => `<div class="item"><div class="head"><b>${esc(v.name || v.email)}</b>${v.note ? `<span>${esc(v.note)}</span>` : ''}<span class="when">${esc(when(v.ts))}</span></div>${itemDiff(v.diff_items)}
      ${d.can_edit && cur && v.id !== cur.id ? `<button class="btn small" data-restore="${v.id}">Restore this version</button>` : ''}</div>`).join('') : '<p class="muted">No versions yet.</p>'}</div>`;
  if (cur) {
    const b = $('#cpy'); if (b) b.onclick = () => copy(cur.input, 'Loadout');
    const r = $('#cpyrlc'); if (r) r.onclick = () => copy(cur.rlc, 'RLC preset');
    const q = $('#cpysqf'); if (q) q.onclick = () => copy(cur.sqf, 'Fill script');
  }
  if (d.can_edit) wireEditor(s, cur);
  app.querySelectorAll('[data-restore]').forEach(b => b.onclick = async () => {
    const v = await api('/api/version/' + b.dataset.restore);
    $('#paste').value = v.input; $('#note').value = 'Restored the version of ' + when(v.ts); $('#paste').scrollIntoView({behavior: 'smooth'}); $('#pv').click();
  });
}

function editorPanel(s, cur) {
  const cefo = s.kind === 'cefo';
  return `<h2>Update this ${cefo ? 'role' : 'vehicle'}</h2>
  <div class="panel stack">
    <p class="small muted" style="margin:0">${cefo ? 'Build the kit in the ACE Arsenal, press Export, paste it here.' :
      'Paste the vehicle\'s contents: an RLC preset (one vehicle, from the RLC export), an ACE export, or one <code>class, count</code> per line.'}
      You see what changes before anything is saved.</p>
    <textarea id="paste" rows="6" placeholder="${cefo ? '[[&quot;UK3CB_BAF_L85A3&quot;,…' : 'RLC-presets!^Chinook!SmokeShellGreen!20!…'}"></textarea>
    <div class="row"><button class="btn" id="pv">Show what changes</button>
      <input type="text" id="note" placeholder="Note for the changelog (optional)" style="flex:1;min-width:200px">
      <button class="btn pri" id="sv" disabled>Save</button></div>
    <div id="pvout"></div>
    ${cur ? `<div><h3>The column for the sheet</h3><p class="small muted" style="margin:0 0 6px">Exactly the lines of the current loadout, in the sheet's order: paste into the sheet at ${esc(s.col)}${s.first_row}.</p>
      <textarea rows="5" readonly id="coltext">${esc(cur.text)}</textarea>
      <div class="row" style="margin-top:6px"><button class="btn small" id="cpcol">Copy the column</button>
      ${ST.cfg.google_client_id ? `<button class="btn small" id="wrcol">Write it into the sheet (${esc(s.col)}${s.first_row})</button>` : ''}</div></div>` : ''}
  </div>`;
}

function wireEditor(s, cur) {
  let last = null;
  const out = $('#pvout'), sv = $('#sv'), ta = $('#paste');
  ta.oninput = () => { sv.disabled = true; last = null };
  $('#pv').onclick = async () => {
    out.innerHTML = '<p class="muted loading">Reading…</p>';
    try {
      const r = await api(`/api/slot/${encodeURIComponent(s.key)}/preview`, {method: 'POST', body: {text: ta.value}});
      last = r;
      out.innerHTML = `<div class="cols">
        <div><h3>Against the current loadout</h3>${r.first ? '<p class="small muted">First loadout for this slot.</p>' : diffList(r.diff_items, 'item')}</div>
        <div><h3>Against the sheet column</h3>${diffList(r.diff_sheet)}</div></div>
        ${r.unlabelled.length ? `<div><h3>Items without a CEFO name</h3><p class="small muted" style="margin:0 0 6px">Name them as the CEFO should say it. Saved for everyone; the lines follow.</p>
          <table>${r.unlabelled.map(c => `<tr><td class="mono">${esc(c)}</td><td><input type="text" data-cls="${esc(c)}" value="${esc((r.items.find(i => i.c === c) || {}).label === c ? '' : (r.items.find(i => i.c === c) || {}).label || '')}" placeholder="CEFO wording"></td></tr>`).join('')}</table>
          <button class="btn small" id="savelabels" style="margin-top:6px">Save the names</button></div>` : ''}
        <div><h3>New lines</h3><ul class="lines">${r.lines.map(l => `<li><span class="q">${l.qty}x</span><span>${esc(l.label)}</span></li>`).join('')}</ul></div>`;
      sv.disabled = !(r.first || r.diff_items.length);
      if (sv.disabled) out.insertAdjacentHTML('afterbegin', '<p class="small muted">Same items as the current loadout: nothing to save.</p>');
      const sl = $('#savelabels');
      if (sl) sl.onclick = async () => {
        for (const i of out.querySelectorAll('[data-cls]')) if (i.value.trim()) await api('/api/labels', {method: 'POST', body: {c: i.dataset.cls, label: i.value}});
        toast('Names saved'); $('#pv').click();
      };
    } catch (e) { out.innerHTML = `<p class="bad">${esc(e.message)}</p>`; sv.disabled = true }
  };
  sv.onclick = async () => {
    if (!last) return;
    sv.disabled = true;
    try {
      await api(`/api/slot/${encodeURIComponent(s.key)}/save`, {method: 'POST', body: {text: ta.value, note: $('#note').value}});
      toast('Saved. Players get the new loadout now.'); ST.tabs = null; viewSlot(s.key);
    } catch (e) { toast(e.message, 1); sv.disabled = false }
  };
  const cc = $('#cpcol'); if (cc) cc.onclick = () => copy($('#coltext').value, 'Column');
  const wc = $('#wrcol'); if (wc) wc.onclick = () => writeColumn(s, cur);
}

/* the editor's own Google account writes the column (Sheets API, their own edit rights on the sheet) */
function sheetToken() {
  return new Promise((ok, no) => {
    if (!google?.accounts?.oauth2) return no(new Error('Google is still loading'));
    const c = google.accounts.oauth2.initTokenClient({client_id: ST.cfg.google_client_id, scope: 'https://www.googleapis.com/auth/spreadsheets',
      hint: ST.me.email, callback: r => r.error ? no(new Error(r.error)) : ok(r.access_token)});
    c.requestAccessToken();
  });
}
async function writeColumn(s, cur) {
  const lines = cur.text.split('\n'), n = Math.max(lines.length, s.lines.length);
  const vals = Array.from({length: n}, (_, i) => [lines[i] || '']);
  const range = `'${s.tab.replace(/'/g, "''")}'!${s.col}${s.first_row}:${s.col}${s.first_row + n - 1}`;
  if (!confirm(`Write ${lines.length} lines into ${range}?\nThe cells there are overwritten (${n - lines.length} emptied).`)) return;
  try {
    const tok = await sheetToken();
    const r = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${ST.cfg.sheet_id}/values/${encodeURIComponent(range)}?valueInputOption=RAW`,
      {method: 'PUT', headers: {Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json'}, body: JSON.stringify({range, values: vals})});
    if (!r.ok) throw new Error((await r.json()).error?.message || r.status);
    await api('/api/refresh', {method: 'POST'}); ST.tabs = null;
    toast('Written into the sheet'); viewSlot(s.key);
  } catch (e) { toast('Could not write: ' + e.message, 1) }
}

/* ---------- what changed ---------- */
async function viewChanges() {
  const [rows, tabs] = await Promise.all([api('/api/changes?limit=200'), loadTabs()]);
  const f = ST.chFilter || '';
  const list = f ? rows.filter(v => v.slot_key.startsWith(f + ':')) : rows;
  app.innerHTML = `<h1>What changed</h1><p class="sub">Every update of a loadout or a vehicle, newest first.</p>
    <div class="chips"><button class="chip${f ? '' : ' on'}" data-f="">All</button>${tabs.tabs.map(t => `<button class="chip${f === t.gid ? ' on' : ''}" data-f="${t.gid}">${esc(t.name.trim())}</button>`).join('')}</div>
    <div class="feed">${list.length ? list.map(v => `<div class="item"><div class="head"><a href="#/slot/${encodeURIComponent(v.slot_key)}"><b>${esc(v.role)}</b></a>
      <span class="muted">${esc(v.unit)} · ${esc((v.tab || '').trim())}</span><span class="when">${esc(v.name || v.email)}, ${esc(when(v.ts))}</span></div>
      ${v.note ? `<p class="small" style="margin:4px 0">${esc(v.note)}</p>` : ''}${itemDiff(v.diff_items)}
      ${v.diff_sheet.length ? `<details><summary class="small muted">The sheet column differed in ${v.diff_sheet.length} line(s) then</summary>${diffList(v.diff_sheet)}</details>` : '<p class="small ok" style="margin:4px 0 0">Matched the sheet column.</p>'}</div>`).join('') : '<p class="muted">Nothing yet.</p>'}</div>`;
  app.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { ST.chFilter = b.dataset.f; viewChanges() });
}

/* ---------- my loadouts ---------- */
const LOCAL = 'cefo.mine';
const localMine = () => JSON.parse(localStorage.getItem(LOCAL) || '[]');
async function allMine() {
  const loc = localMine().map(x => ({...x, local: true}));
  if (!ST.me.signed_in) return loc;
  try { return [...(await api('/api/mine')), ...loc] } catch { return loc }
}
async function viewMine() {
  const list = await allMine(), d = await loadTabs();
  const slotName = k => { for (const t of d.tabs) for (const s of t.slots) if (s.key === k) return s.role + ' · ' + s.unit; return '' };
  app.innerHTML = `<h1>My loadouts</h1><p class="sub">${ST.me.signed_in ? 'Saved with your Google account.' : 'Saved in this browser. Sign in with Google to keep them on every device.'}
    Start from a role (its page › Build my own) or paste your own export.</p>
    <div class="row" style="margin-bottom:14px"><a class="btn pri" href="#/build/new">Start from an export</a></div>
    <div class="grid">${list.map(m => `<div class="card"><div class="unit">${esc(slotName(m.slot_key) || 'own loadout')}${m.local ? ' · this browser' : ''}</div>
      <div class="role">${esc(m.name)}</div><div class="row"><button class="btn small" data-c="${m.local ? 'l' + m.id : m.id}">Copy for ACE</button>
      <a class="btn small" href="#/build/mine/${m.local ? 'l' + m.id : m.id}">Edit</a><button class="btn small danger" data-d="${m.local ? 'l' + m.id : m.id}">Delete</button></div>
      <div class="muted small" style="margin-top:6px">${esc(when(m.ts))}</div></div>`).join('') || '<p class="muted">None yet.</p>'}</div>`;
  const find = id => list.find(m => (m.local ? 'l' + m.id : String(m.id)) === id);
  app.querySelectorAll('[data-c]').forEach(b => b.onclick = () => copy(find(b.dataset.c).input, 'Loadout'));
  app.querySelectorAll('[data-d]').forEach(b => b.onclick = async () => {
    const m = find(b.dataset.d); if (!confirm('Delete "' + m.name + '"?')) return;
    if (m.local) localStorage.setItem(LOCAL, JSON.stringify(localMine().filter(x => x.id !== m.id))); else await api('/api/mine/' + m.id, {method: 'DELETE'});
    viewMine();
  });
}

/* ---------- the builder: a loadout you can change and keep ---------- */
const SLOT_NAMES = ['Primary', 'Launcher', 'Handgun', 'Uniform', 'Vest', 'Backpack', 'Headgear', 'Facewear', 'Binoculars'];
const LINKED = ['Map', 'GPS', 'Radio', 'Compass', 'Watch', 'NVG'];
function parseExport(t) {
  let a; try { a = JSON.parse(String(t).trim()) } catch { throw new Error('That is not an ACE arsenal export.') }
  const wrapped = Array.isArray(a) && a.length === 2 && Array.isArray(a[0]) && a[0].length >= 10;
  const lo = wrapped ? a[0] : a;
  if (!Array.isArray(lo) || lo.length < 10) throw new Error('That is not an ACE arsenal export.');
  return {lo, ext: wrapped ? a[1] : null};
}
const exportOf = B => JSON.stringify(B.ext != null ? [B.lo, B.ext] : B.lo);
function classesOf(lo) {
  const out = new Set(), w = x => { if (Array.isArray(x) && x[0]) { out.add(x[0]); [x[1], x[2], x[3], x[6]].forEach(a => a && out.add(a)); [x[4], x[5]].forEach(m => Array.isArray(m) && m[0] && out.add(m[0])) } };
  [0, 1, 2, 8].forEach(i => w(lo[i]));
  [3, 4, 5].forEach(i => { const b = lo[i]; if (Array.isArray(b) && b[0]) { out.add(b[0]); (b[1] || []).forEach(e => Array.isArray(e[0]) ? w(e[0]) : out.add(e[0])) } });
  [lo[6], lo[7], ...(lo[9] || [])].forEach(x => x && out.add(x));
  return [...out];
}
async function names(classes) {
  const todo = classes.filter(c => !(c in ST.names));
  if (todo.length) Object.assign(ST.names, await api('/api/names', {method: 'POST', body: {c: todo}}).catch(() => ({})));
  return c => ST.names[c] || c;
}

async function viewBuild(arg) {
  let B = {name: '', slot_key: '', id: null, local: false};
  if (arg === 'new') {
    B.lo = null;
  } else if (arg.startsWith('mine/')) {
    const id = arg.slice(5), m = (await allMine()).find(x => (x.local ? 'l' + x.id : String(x.id)) === id);
    if (!m) return app.innerHTML = '<p class="empty">Not found.</p>';
    Object.assign(B, {name: m.name, slot_key: m.slot_key || '', id: m.id, local: !!m.local}, parseExport(m.input));
  } else {
    const d = ST.slot[arg] || await api('/api/slot/' + encodeURIComponent(arg));
    if (!d.current) return app.innerHTML = '<p class="empty">This slot has no loadout yet.</p>';
    Object.assign(B, {name: 'My ' + d.slot.role, slot_key: arg, base: d.slot}, parseExport(d.current.input));
  }
  ST.build = B;
  renderBuild();
}
async function renderBuild() {
  const B = ST.build;
  if (!B.lo) {
    app.innerHTML = `<h1>New loadout</h1><p class="sub">Paste an ACE arsenal export to start from.</p><textarea id="src" rows="6"></textarea>
      <p><button class="btn pri" id="go">Use it</button></p>`;
    $('#go').onclick = () => { try { Object.assign(B, parseExport($('#src').value)); B.name = B.name || 'My loadout'; renderBuild() } catch (e) { toast(e.message, 1) } };
    return;
  }
  const lo = B.lo, nm = await names(classesOf(lo));
  const weapon = (w, i) => !Array.isArray(w) || !w[0] ? '' : `<div class="box"><div class="bh">${SLOT_NAMES[i]}: ${esc(nm(w[0]))} <span class="muted small mono">${esc(w[0])}</span>
      <button class="btn small danger" data-rmw="${i}" style="margin-left:auto">Remove</button></div>
      <div class="small muted">${[w[1], w[2], w[3], w[6]].filter(Boolean).map(nm).map(esc).join(' · ')}${[w[4], w[5]].filter(m => Array.isArray(m) && m[0]).map(m => ' · loaded: ' + esc(nm(m[0]))).join('')}</div></div>`;
  const box = i => {
    const b = lo[i]; if (!Array.isArray(b) || !b[0]) return '';
    return `<div class="box"><div class="bh">${SLOT_NAMES[i]}: ${esc(nm(b[0]))} <span class="muted small mono">${esc(b[0])}</span>
      <button class="btn small danger" data-rmb="${i}" style="margin-left:auto">Remove with contents</button></div>
      <table>${(b[1] || []).map((e, j) => {
        const isW = Array.isArray(e[0]), c = isW ? e[0][0] : e[0], cnt = typeof e[1] === 'number' ? e[1] : 1;
        return `<tr><td>${esc(nm(c))} <span class="muted small mono">${esc(c)}</span></td><td style="width:90px">${typeof e[1] === 'number' ? `<input type="number" min="0" max="99" value="${cnt}" data-n="${i}:${j}">` : '1'}</td>
          <td style="width:40px"><button class="btn small danger" data-rme="${i}:${j}" title="Remove">✕</button></td></tr>`;
      }).join('')}</table></div>`;
  };
  const gear = [6, 7].filter(i => lo[i]).map(i => `<div class="box"><div class="bh">${SLOT_NAMES[i]}: ${esc(nm(lo[i]))}<button class="btn small danger" data-rmg="${i}" style="margin-left:auto">Remove</button></div></div>`).join('')
    + (lo[9] || []).map((c, j) => c ? `<div class="box"><div class="bh">${LINKED[j] || 'Item'}: ${esc(nm(c))}<button class="btn small danger" data-rml="${j}" style="margin-left:auto">Remove</button></div></div>` : '').join('');
  app.innerHTML = `<p class="muted small"><a href="#/mine">My loadouts</a>${B.base ? ' · from ' + esc(B.base.role) : ''}</p>
    <h1>Build a loadout</h1>
    <div class="row" style="margin:10px 0 16px"><input type="text" id="bname" value="${esc(B.name)}" style="max-width:320px" placeholder="Name">
      <button class="btn pri" id="bsave">Save</button><button class="btn" id="bcopy">Copy for ACE Arsenal</button>
      <button class="btn" id="bpaste">Replace from an export…</button></div>
    <div id="cmp"></div>
    <div class="cols"><div>${[0, 1, 2, 8].map(i => weapon(lo[i], i)).join('')}${gear}</div><div>${[3, 4, 5].map(box).join('')}</div></div>`;
  $('#bname').oninput = e => B.name = e.target.value;
  $('#bcopy').onclick = () => copy(exportOf(B), 'Loadout');
  $('#bpaste').onclick = () => { const t = prompt('Paste the ACE arsenal export'); if (t) try { Object.assign(B, parseExport(t)); renderBuild() } catch (e) { toast(e.message, 1) } };
  $('#bsave').onclick = saveBuild;
  const re = () => { renderBuild() };
  app.querySelectorAll('[data-rmw]').forEach(b => b.onclick = () => { lo[+b.dataset.rmw] = []; re() });
  app.querySelectorAll('[data-rmb]').forEach(b => b.onclick = () => { lo[+b.dataset.rmb] = []; re() });
  app.querySelectorAll('[data-rmg]').forEach(b => b.onclick = () => { lo[+b.dataset.rmg] = ''; re() });
  app.querySelectorAll('[data-rml]').forEach(b => b.onclick = () => { lo[9][+b.dataset.rml] = ''; re() });
  app.querySelectorAll('[data-rme]').forEach(b => b.onclick = () => { const [i, j] = b.dataset.rme.split(':').map(Number); lo[i][1].splice(j, 1); re() });
  app.querySelectorAll('[data-n]').forEach(inp => inp.onchange = () => { const [i, j] = inp.dataset.n.split(':').map(Number), v = Math.max(0, Math.min(99, parseInt(inp.value) || 0));
    if (v === 0) lo[i][1].splice(j, 1); else lo[i][1][j][1] = v; re() });
  if (B.slot_key) {
    try {
      const d = await api('/api/compare', {method: 'POST', body: {slot_key: B.slot_key, input: exportOf(B)}});
      const over = d.filter(x => x.kind === 'add' || (x.kind === 'chg' && x.n > x.was));
      $('#cmp').innerHTML = `<div class="panel" style="margin-bottom:14px"><h3 style="margin-top:0">Against the CEFO</h3>${diffList(d, 'item')}
        ${over.length ? `<p class="small warn">${over.length} item(s) more than the CEFO gives. Check with your section commander.</p>` : d.length ? '<p class="small ok">Within the CEFO.</p>' : ''}</div>`;
    } catch { }
  }
}
async function saveBuild() {
  const B = ST.build, name = (B.name || '').trim();
  if (!name) return toast('Give it a name', 1);
  const input = exportOf(B);
  if (ST.me.signed_in && !B.local) {
    try { const r = await api('/api/mine', {method: 'POST', body: {id: B.id, name, slot_key: B.slot_key, input}}); B.id = r.id; toast('Saved') } catch (e) { toast(e.message, 1) }
  } else {
    const all = localMine(); const id = B.id || Date.now();
    const i = all.findIndex(x => x.id === id), row = {id, name, slot_key: B.slot_key, input, ts: new Date().toISOString()};
    if (i >= 0) all[i] = row; else all.unshift(row);
    localStorage.setItem(LOCAL, JSON.stringify(all)); B.id = id; B.local = true; toast('Saved in this browser');
  }
}

/* ---------- labels ---------- */
async function viewLabels() {
  const d = await api('/api/labels');
  const src = {label: 'set here', master: 'MASTER sheet', name: 'arsenal name', class: 'no name'};
  app.innerHTML = `<h1>Labels</h1><p class="sub">How a class is written in the CEFO. The MASTER tab's Classes column comes first; set a label here where it is missing or wrong. A line in the sheet is matched by this text.</p>
    <table><tr><th>Class</th><th>CEFO label</th><th>From</th></tr>${d.used.map(u => `<tr><td class="mono">${esc(u.c)}</td>
      <td><input type="text" value="${esc(u.label === u.c ? '' : u.label)}" data-c="${esc(u.c)}" placeholder="${esc(u.c)}"></td><td class="small ${u.src === 'class' ? 'warn' : 'muted'}">${src[u.src]}</td></tr>`).join('')}</table>
    <p class="muted small">Only classes used in a stored loadout are listed.</p>`;
  app.querySelectorAll('[data-c]').forEach(i => i.onchange = async () => { await api('/api/labels', {method: 'POST', body: {c: i.dataset.c, label: i.value}}); ST.tabs = null; toast('Saved') });
}

/* ---------- public feeds ---------- */
function viewFeeds() {
  const o = location.origin, row = (p, what) => `<tr><td>${what}</td><td><div class="copybox"><input readonly value="${o + p}"><button class="btn small" data-u="${o + p}">Copy</button><a class="btn small" href="${p}" target="_blank">Open</a></div></td></tr>`;
  app.innerHTML = `<h1>Crate &amp; RLC</h1><p class="sub">Public, read-only links. They always carry the newest loadouts, so the CSM crate and RLC never need updating by hand.</p>
    <table>${row('/public/crate.sqf', 'CSM crate: every role as one SQF array <code>[[tab, unit, role, key, loadout], …]</code>')}
    ${row('/public/loadouts.json', 'Every role as JSON')}
    ${row('/public/rlc.txt', 'Every vehicle as one RLC preset import')}
    ${row('/public/stores.json', 'Every vehicle\'s contents as JSON')}
    ${row('/public/version', 'Version: changes with every update (poll this)')}
    ${row('/arma/cefo_crate.sqf', 'The crate script for the mission')}</table>
    <h2>In game</h2><p>The crate script fetches <code>crate.sqf</code> once per mission start with a URL extension and adds one ACE action per role to the crate.
    Without an extension an admin pastes the content of <code>crate.sqf</code> in the debug console instead. Details are at the top of the crate script.</p>`;
  app.querySelectorAll('[data-u]').forEach(b => b.onclick = () => copy(b.dataset.u, 'Link'));
}

/* ---------- admin ---------- */
async function viewAdmin() {
  const [a, d] = await Promise.all([api('/api/admin'), loadTabs()]);
  const tabName = g => g === '*' ? 'all tabs' : (d.tabs.find(t => t.gid === g)?.name.trim() || g);
  app.innerHTML = `<h1>Admin</h1>
    <h2>Sheet</h2><p class="small muted">The CEFO spreadsheet, readable by link. Loadouts stay with their slots when you switch to a copy of the same sheet.</p>
    <div class="row"><input type="text" id="sid" value="${esc(a.sheet_id)}" style="max-width:520px"><button class="btn" id="ssave">Use this sheet</button>
      <a class="btn small" target="_blank" href="https://docs.google.com/spreadsheets/d/${esc(a.sheet_id)}/edit">Open</a></div>
    <h2>Editors</h2><p class="small muted">Who may update loadouts (the Sergeant Majors), by Google account. Admins (${esc(a.admins.join(', ') || 'none, set ADMIN_EMAILS')}) may always.</p>
    <table><tr><th>Google account</th><th>May change</th><th></th></tr>${a.editors.map(e => `<tr><td>${esc(e.email)}</td><td>${JSON.parse(e.tabs).map(tabName).map(esc).join(', ')}</td>
      <td><button class="btn small danger" data-del="${esc(e.email)}">Remove</button></td></tr>`).join('')}</table>
    <div class="row" style="margin-top:10px"><input type="email" id="eemail" placeholder="name@gmail.com" style="max-width:280px">
      <select id="etab" style="max-width:280px"><option value="*">All tabs</option>${d.tabs.map(t => `<option value="${t.gid}">${esc(t.name.trim())}</option>`).join('')}</select>
      <button class="btn pri" id="eadd">Add editor</button></div>`;
  $('#ssave').onclick = async () => { try { await api('/api/admin/sheet', {method: 'POST', body: {sheet_id: $('#sid').value}}); ST.tabs = null; toast('Sheet set'); viewAdmin() } catch (e) { toast(e.message, 1) } };
  $('#eadd').onclick = async () => {
    const email = $('#eemail').value.trim(), tab = $('#etab').value;
    const ex = a.editors.find(e => e.email === email.toLowerCase()), tabs = ex && tab !== '*' ? [...new Set([...JSON.parse(ex.tabs).filter(x => x !== '*'), tab])] : [tab];
    try { await api('/api/admin/editors', {method: 'POST', body: {email, tabs}}); viewAdmin() } catch (e) { toast(e.message, 1) } };
  app.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => { await api('/api/admin/editors/' + encodeURIComponent(b.dataset.del), {method: 'DELETE'}); viewAdmin() });
}

/* ---------- routing ---------- */
async function route() {
  const h = location.hash.replace(/^#\/?/, ''), [r, ...rest] = h.split('/'), arg = decodeURIComponent(rest.join('/'));
  document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('on', a.dataset.r === (r === 'slot' ? '' : r === 'build' ? 'mine' : r)));
  window.scrollTo(0, 0);
  try {
    if (r === 'slot') await viewSlot(arg);
    else if (r === 'changes') await viewChanges();
    else if (r === 'mine') await viewMine();
    else if (r === 'build') await viewBuild(arg);
    else if (r === 'labels') await viewLabels();
    else if (r === 'feeds') viewFeeds();
    else if (r === 'admin') await viewAdmin();
    else await viewHome();
  } catch (e) { app.innerHTML = `<p class="empty bad">${esc(e.message)}</p>` }
}
window.addEventListener('hashchange', route);
(async () => {
  try { ST.cfg = await api('/api/config'); ST.me = ST.cfg.me } catch (e) { ST.cfg = {} }
  renderWho(); route();
})();
