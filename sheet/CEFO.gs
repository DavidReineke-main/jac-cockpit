/**
 * 4IB CEFO tools: the sheet stays the CEFO, the loadout behind each slot is the real ACE arsenal export.
 *
 * Install (only in a COPY of the CEFO sheet while we test): Extensions > Apps Script, replace Code.gs with this file,
 * save, reload the sheet. A "CEFO" menu appears for everyone who can edit the sheet.
 *
 * What it adds to the spreadsheet:
 *  - Labels     label <-> classes. One row per CEFO wording, e.g. "Virtus Webbing A/1-A/4/Virtus Rifleman" with
 *               every class it stands for (first = default). New classes land here automatically with the arsenal name,
 *               marked "auto", so the CSM can reword them. Edit freely.
 *  - _loadouts  (hidden) the arsenal export behind each slot column. Machine data: do not edit by hand.
 *  - _changes   (hidden) what each update changed, who and when.
 *
 * Menu:
 *  - Copy this slot for the ACE arsenal        the export of the selected slot, to paste in ACE Arsenal > Import
 *  - Update this slot from an arsenal export   the CSM builds the kit in the arsenal, Export, pastes it here:
 *                                              preview of the changes, then the slot's lines are rewritten from the labels
 *  - Player copy links on the role names       the role name (row 3) of every stored slot links to the copy page,
 *                                              so players with view access copy their kit with one click.
 *                                              The page reads _loadouts, so the sheet must be viewable by link
 *  - Everything for the CSM crate              all slots as one SQF array, for the in-game admin update
 */
const CFG = {
  unitRow: 2,          // "ALIC Squadron", "No. 18 Squadron" …
  roleRow: 3,          // "FAC", "Pilot" …
  firstLine: 4,        // first item line under the role
  copyPage: 'https://davidreineke-main.github.io/jac-cockpit/copy.html',
  namesApi: 'https://jac-cockpit.davidreineke.de/api/arsenal/names',
  labels: 'Labels', data: '_loadouts', changes: '_changes',
};
const DATA_HEAD = ['Key', 'Tab', 'Column', 'Unit', 'Role', 'Loadout (ACE export)', 'Updated', 'By'];

function onOpen() {
  SpreadsheetApp.getUi().createMenu('CEFO')
    .addItem('Copy this slot for the ACE arsenal', 'menuCopy')
    .addItem('Update this slot from an arsenal export…', 'menuPaste')
    .addSeparator()
    .addItem('Player copy links on the role names', 'menuLinks')
    .addItem('Everything for the CSM crate (in-game admin)', 'menuCrate')
    .addToUi();
}

/* ---------- slots ---------- */
const colLetter = c => { let s = ''; for (; c > 0; c = Math.floor((c - 1) / 26)) s = String.fromCharCode(65 + (c - 1) % 26) + s; return s; };

function slotAt(sh, col) {
  const role = sh.getRange(CFG.roleRow, col).getDisplayValue().trim();
  if (!role) return null;
  let unit = '';
  for (let c = col; c >= 1 && !unit; c--) unit = sh.getRange(CFG.unitRow, c).getDisplayValue().trim();
  return { sheetId: sh.getSheetId(), tab: sh.getName(), col, letter: colLetter(col), unit, role, key: sh.getSheetId() + ':' + colLetter(col) };
}

function selectedSlot() {
  const sh = SpreadsheetApp.getActiveSheet(), c = sh.getActiveCell().getColumn();
  const s = slotAt(sh, c) || (c > 1 ? slotAt(sh, c - 1) : null);
  if (!s || [CFG.labels, CFG.data, CFG.changes].includes(sh.getName())) throw new Error('Select a cell in a slot column of a CEFO tab (the role name is in row ' + CFG.roleRow + ').');
  return s;
}

function sheetById(id) { return SpreadsheetApp.getActive().getSheets().find(x => x.getSheetId() === +id); }

function slotLines(sh, col) {
  const last = sh.getRange(sh.getMaxRows(), col).getNextDataCell(SpreadsheetApp.Direction.UP).getRow();
  if (last < CFG.firstLine) return [];
  return sh.getRange(CFG.firstLine, col, last - CFG.firstLine + 1, 1).getDisplayValues().map(r => r[0]);
}

/* ---------- helper tabs ---------- */
function tab(name, head, hidden) {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name, ss.getSheets().length);
    sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold');
    sh.setFrozenRows(1);
    if (hidden) sh.hideSheet();
  }
  return sh;
}
const dataTab = () => tab(CFG.data, DATA_HEAD, true);
const labelTab = () => tab(CFG.labels, ['Label (as the CEFO says it)', 'Classes (comma separated, first = default)', 'Note'], false);
const changeTab = () => tab(CFG.changes, ['When', 'Tab', 'Unit', 'Role', 'Changes', 'By'], true);

function dataRows() {
  const sh = dataTab(), n = sh.getLastRow() - 1;
  return n > 0 ? sh.getRange(2, 1, n, DATA_HEAD.length).getValues().map((r, i) => ({ row: i + 2, key: r[0], tab: r[1], letter: r[2], unit: r[3], role: r[4], loadout: r[5] })) : [];
}

function labelMap() {
  const sh = labelTab(), n = sh.getLastRow() - 1, m = {};
  if (n > 0) sh.getRange(2, 1, n, 2).getValues().forEach(([label, classes]) => {
    String(classes).split(',').map(c => c.trim()).filter(Boolean).forEach(c => { if (label && !m[c.toLowerCase()]) m[c.toLowerCase()] = String(label).trim(); });
  });
  return m;
}

/* ---------- the arsenal export ---------- */
// ACE Arsenal > Export gives the loadout array, newer versions [loadout, extended]. Both are valid JSON
function parseExport(text) {
  const t = String(text || '').trim();
  let a;
  try { a = JSON.parse(t); } catch (e) { throw new Error('That is not an ACE arsenal export. In the arsenal press Export, then paste here.'); }
  const lo = Array.isArray(a) && a.length === 2 && Array.isArray(a[0]) && a[0].length >= 10 ? a[0] : a;
  if (!Array.isArray(lo) || lo.length < 10) throw new Error('That is not an ACE arsenal export (expected the loadout array).');
  return { raw: t, lo };
}

// every class in the loadout with its count, in arsenal order
function itemsOf(lo) {
  const out = [], idx = {};
  const add = (c, n) => { if (!c || typeof c !== 'string') return; const k = c.toLowerCase(); if (k in idx) out[idx[k]].n += n; else { idx[k] = out.length; out.push({ c, n }); } };
  const weapon = (w, n) => {
    if (!Array.isArray(w) || !w[0]) return;
    add(w[0], n); [w[1], w[2], w[3], w[6]].forEach(x => add(x, n));
    [w[4], w[5]].forEach(m => { if (Array.isArray(m) && m[0]) add(m[0], n); });
  };
  [0, 1, 2].forEach(i => weapon(lo[i], 1));
  [3, 4, 5].forEach(i => {
    const box = lo[i];
    if (!Array.isArray(box) || !box[0]) return;
    add(box[0], 1);
    (box[1] || []).forEach(e => Array.isArray(e[0]) ? weapon(e[0], +e[1] || 1) : add(e[0], +e[1] || 1));
  });
  add(lo[6], 1); add(lo[7], 1);
  weapon(lo[8], 1);
  (lo[9] || []).forEach(x => add(x, 1));
  return out;
}

function autoNames(classes) {
  const out = {};
  for (let i = 0; i < classes.length; i += 100) {
    try {
      const r = UrlFetchApp.fetch(CFG.namesApi + '?c=' + encodeURIComponent(classes.slice(i, i + 100).join(',')), { muteHttpExceptions: true });
      if (r.getResponseCode() === 200) Object.assign(out, JSON.parse(r.getContentText()));
    } catch (e) { /* no names: the class stays as it is, the CSM words it in Labels */ }
  }
  return out;
}

const LINE = /^\s*(\d+)\s*x\s*(.+?)\s*$/i;
const labelKey = s => String(s).toLowerCase().replace(/\s+/g, ' ').trim();

// the slot's lines from the export: "2x <label>", in the order the column has them now, new labels at the end
function buildLines(lo, current, addAuto) {
  const items = itemsOf(lo), map = labelMap();
  const unknown = items.map(x => x.c).filter(c => !map[c.toLowerCase()]);
  const auto = [];
  if (unknown.length) {
    const names = autoNames(unknown);
    unknown.forEach(c => { const lab = names[c] ? names[c].n : c; map[c.toLowerCase()] = lab; auto.push([lab, c, names[c] ? 'auto, check the wording' : 'auto, class not in the catalogue']); });
    if (addAuto) { const sh = labelTab(); sh.getRange(sh.getLastRow() + 1, 1, auto.length, 3).setValues(auto); }
  }
  const by = {}, order = [];
  items.forEach(x => { const l = map[x.c.toLowerCase()], k = labelKey(l); if (!(k in by)) { by[k] = { label: l, n: 0 }; order.push(k); } by[k].n += x.n; });
  const pos = {};
  current.forEach((t, i) => { const m = LINE.exec(t), k = labelKey(m ? m[2] : t); if (k && !(k in pos)) pos[k] = i; });
  order.sort((a, b) => (a in pos ? pos[a] : 1e4 + order.indexOf(a)) - (b in pos ? pos[b] : 1e4 + order.indexOf(b)));
  return { lines: order.map(k => by[k].n + 'x ' + by[k].label), auto };
}

function diffLines(oldL, newL) {
  const parse = t => { const m = LINE.exec(t); return m ? { k: labelKey(m[2]), n: +m[1], t } : { k: labelKey(t), n: null, t }; };
  const o = oldL.filter(t => t.trim()).map(parse), n = newL.map(parse), om = {}, nm = {};
  o.forEach(x => { om[x.k] = x; }); n.forEach(x => { nm[x.k] = x; });
  const out = [];
  n.forEach(x => { const y = om[x.k]; if (!y) out.push({ kind: 'add', t: x.t }); else if (y.n !== x.n) out.push({ kind: 'chg', t: x.t, was: y.t }); });
  o.forEach(x => { if (!nm[x.k]) out.push({ kind: 'del', t: x.t }); });
  return out;
}

/* ---------- called from the dialogs ---------- */
function previewPaste(sheetId, col, text) {
  const sh = sheetById(sheetId), s = slotAt(sh, col), { lo } = parseExport(text), cur = slotLines(sh, col);
  const b = buildLines(lo, cur, false);
  return { slot: s, lines: b.lines, auto: b.auto, diff: diffLines(cur, b.lines) };
}

function applyPaste(sheetId, col, text) {
  const lock = LockService.getDocumentLock(); lock.waitLock(20000);
  try {
    const sh = sheetById(sheetId), s = slotAt(sh, col), ex = parseExport(text), cur = slotLines(sh, col);
    const { lines } = buildLines(ex.lo, cur, true), diff = diffLines(cur, lines);
    const rows = Math.max(cur.length, lines.length);
    if (rows) sh.getRange(CFG.firstLine, col, rows, 1).setValues(Array.from({ length: rows }, (_, i) => [lines[i] || '']));
    const who = Session.getActiveUser().getEmail() || '', now = new Date();
    const d = dataTab(), hit = dataRows().find(r => r.key === s.key), row = [s.key, s.tab, s.letter, s.unit, s.role, ex.raw, now, who];
    if (hit) d.getRange(hit.row, 1, 1, row.length).setValues([row]); else d.appendRow(row);
    const txt = diff.map(x => (x.kind === 'add' ? '+ ' : x.kind === 'del' ? '− ' : '~ ') + x.t + (x.was ? ' (was ' + x.was + ')' : '')).join('\n');
    if (txt) changeTab().appendRow([now, s.tab, s.unit, s.role, txt, who]);
    setLink(sh, s);
    return { n: diff.length };
  } finally { lock.releaseLock(); }
}

/* ---------- menu ---------- */
function dialog(html, title, h) {
  SpreadsheetApp.getUi().showModalDialog(HtmlService.createHtmlOutput(STYLE + html).setWidth(640).setHeight(h || 520), title);
}
const STYLE = '<style>body{font:13px/1.4 Arial,sans-serif;margin:0}textarea{width:100%;box-sizing:border-box;font:12px monospace}button{font:inherit;padding:6px 14px;margin:8px 8px 0 0;cursor:pointer}'
  + '.add{color:#137333}.del{color:#c5221f}.chg{color:#b06000}.meta{color:#5f6368}ul{padding-left:18px;margin:6px 0}</style>';
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function copyBox(text, note) {
  return '<p class="meta">' + note + '</p><textarea id="t" rows="14" readonly>' + esc(text) + '</textarea>'
    + '<button onclick="var t=document.getElementById(\'t\');t.select();document.execCommand(\'copy\');this.textContent=\'Copied\'">Copy</button>'
    + '<button onclick="google.script.host.close()">Close</button>';
}

function menuCopy() {
  const s = selectedSlot(), hit = dataRows().find(r => r.key === s.key);
  if (!hit) return SpreadsheetApp.getUi().alert('No arsenal export is stored for ' + s.unit + ' ' + s.role + ' yet. Update the slot once from an arsenal export.');
  dialog(copyBox(hit.loadout, esc(s.unit + ' · ' + s.role) + '. In game: ACE Arsenal › Import (it reads the clipboard).'), 'Copy for the ACE arsenal', 420);
}

function menuPaste() {
  const s = selectedSlot();
  dialog('<p><b>' + esc(s.tab + ' · ' + s.unit + ' · ' + s.role) + '</b> (column ' + s.letter + ')</p>'
    + '<p class="meta">Build the kit in the ACE arsenal, press Export, paste it here. You see what changes before anything is written.</p>'
    + '<textarea id="t" rows="8" placeholder="Paste the arsenal export"></textarea><div id="out"></div>'
    + '<button id="pv">Preview</button><button id="go" disabled>Write to the sheet</button><button onclick="google.script.host.close()">Cancel</button>'
    + '<script>var S=' + JSON.stringify([s.sheetId, s.col]) + ',out=document.getElementById("out"),go=document.getElementById("go"),t=document.getElementById("t");'
    + 'function e(x){return String(x).replace(/[&<>]/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;"}[c]})}'
    + 't.oninput=function(){go.disabled=true};'
    + 'document.getElementById("pv").onclick=function(){out.textContent="Reading…";google.script.run.withFailureHandler(function(err){out.innerHTML="<p class=del>"+e(err.message)+"</p>"})'
    + '.withSuccessHandler(function(r){var d=r.diff;out.innerHTML=(d.length?"<ul>"+d.map(function(x){return"<li class="+x.kind+">"+(x.kind=="add"?"+ ":x.kind=="del"?"− ":"~ ")+e(x.t)+(x.was?" <span class=meta>(was "+e(x.was)+")</span>":"")+"</li>"}).join("")+"</ul>":"<p>No change to the lines.</p>")'
    + '+(r.auto.length?"<p class=meta>New in Labels (arsenal names, reword them there): "+r.auto.map(function(a){return e(a[0])}).join(", ")+"</p>":"");go.disabled=false}).previewPaste(S[0],S[1],t.value)};'
    + 'go.onclick=function(){go.disabled=true;out.textContent="Writing…";google.script.run.withFailureHandler(function(err){out.innerHTML="<p class=del>"+e(err.message)+"</p>"})'
    + '.withSuccessHandler(function(r){out.textContent="Written, "+r.n+" change(s). The role name now links to the player copy page.";setTimeout(function(){google.script.host.close()},1500)}).applyPaste(S[0],S[1],t.value)};</script>',
    'Update a slot from the arsenal', 600);
}

// the role name links to the copy page (sheet id + slot key, the page reads _loadouts itself): the text stays plain,
// so whatever reads the sheet as CSV sees the same role name, and the link follows every update
const copyUrl = key => CFG.copyPage + '#s=' + SpreadsheetApp.getActive().getId() + '&k=' + encodeURIComponent(key);
function setLink(sh, s) {
  const c = sh.getRange(CFG.roleRow, s.col);
  c.setRichTextValue(SpreadsheetApp.newRichTextValue().setText(c.getDisplayValue()).setLinkUrl(copyUrl(s.key)).build());
}

function menuLinks() {
  let n = 0;
  dataRows().forEach(r => {
    const sh = sheetById(String(r.key).split(':')[0]);
    if (!sh) return;
    const col = sh.getRange(r.letter + '1').getColumn(), s = slotAt(sh, col);
    if (s) { setLink(sh, s); n++; }
  });
  SpreadsheetApp.getUi().alert(n + ' role name(s) now link to the player copy page.');
}

function menuCrate() {
  const rows = dataRows();
  if (!rows.length) return SpreadsheetApp.getUi().alert('No slot has an arsenal export yet.');
  const sqf = '[' + rows.map(r => '[' + [r.tab, r.unit, r.role].map(x => '"' + String(x).replace(/"/g, '""') + '"').join(',') + ',' + parseExport(r.loadout).raw + ']').join(',\n') + ']';
  dialog(copyBox(sqf, rows.length + ' slots: [tab, unit, role, loadout]. For the in-game admin update of the CSM crate.'), 'Everything for the CSM crate', 480);
}
