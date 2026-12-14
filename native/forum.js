/* The forum as the member who logged in in the app's forum window: their own session, their own rights.
   Everything runs in the main process; the cockpit page only gets results, never the cookies. */
'use strict';
const { net, session } = require('electron');
const fs = require('fs');
const path = require('path');
const M = require('./mybb');

const FORUM = 'https://4thib.co.uk';
const HOST = new URL(FORUM).host;
const PARTITION = 'persist:forum';
const ses = () => session.fromPartition(PARTITION);

/* Only pages of the forum itself, never another host */
function forumUrl(p) {
  const u = new URL(String(p || ''), FORUM + '/');
  if (u.protocol !== 'https:' || u.host !== HOST) throw new Error('Only pages of the forum');
  return u;
}

/* One request with the forum window's cookies; redirects followed, the final address kept */
function request(p, { method = 'GET', form = null } = {}) {
  const url = forumUrl(p);
  return new Promise((resolve, reject) => {
    const req = net.request({ method, url: url.href, session: ses(), useSessionCookies: true, redirect: 'follow' });
    let final = url.href;
    req.on('redirect', (_s, _m, to) => { final = to; });
    req.setHeader('Accept', 'text/html');
    req.on('response', res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, url: final, html: Buffer.concat(chunks).toString('utf8') }));
      res.on('error', reject);
    });
    req.on('error', reject);
    if (form) {
      req.setHeader('Content-Type', 'application/x-www-form-urlencoded; charset=UTF-8');
      req.write(new URLSearchParams(form).toString());
    }
    req.end();
  });
}

async function status() {
  const c = await ses().cookies.get({ url: FORUM, name: 'mybbuser' });
  const uid = c.length ? M.uidFromCookie(c[0].value) : '';
  if (!uid || uid === '0') return { loggedIn: false };
  let name = '';
  try { name = M.profileName((await request(`member.php?action=profile&uid=${uid}`)).html); } catch (e) { /* offline: the id is enough */ }
  return { loggedIn: true, uid, name };
}

async function needLogin() {
  const s = await status();
  if (!s.loggedIn) throw new Error('Log in to the forum first (Forum window)');
  return s;
}

/* Read a page: the page parses it itself (attendance tracker, LOAs, anything the member can see) */
async function get(p) {
  await needLogin();
  const r = await request(p);
  return { status: r.status, url: r.url, html: r.html };
}

async function threads(fid) {
  if (!/^\d+$/.test(String(fid))) throw new Error('No forum number');
  await needLogin();
  const r = await request(`forumdisplay.php?fid=${fid}`);
  const err = M.error(r.html);
  if (err) throw new Error(err);
  return M.threads(r.html, r.url);
}

async function newThread(fid, subject, message) {
  if (!/^\d+$/.test(String(fid))) throw new Error('No forum number');
  await needLogin();
  const page = await request(`newthread.php?fid=${fid}`);
  const key = M.hidden(page.html, 'my_post_key');
  if (!key) throw new Error(M.error(page.html) || 'The forum did not offer a new thread here');
  const r = await request(`newthread.php?fid=${fid}&processed=1`, { method: 'POST', form: {
    my_post_key: key, subject, message, action: 'do_newthread', posthash: M.hidden(page.html, 'posthash'),
    'postoptions[signature]': '1', submit: 'Post Thread' } });
  const err = M.error(r.html);
  if (err || !/(thread-\d+|showthread\.php)/.test(r.url)) throw new Error(err || 'The forum did not confirm the thread');
  return { url: r.url };
}

async function reply(tid, message) {
  if (!/^\d+$/.test(String(tid))) throw new Error('No thread number');
  await needLogin();
  const page = await request(`newreply.php?tid=${tid}`);
  const key = M.hidden(page.html, 'my_post_key');
  if (!key) throw new Error(M.error(page.html) || 'The forum did not offer a reply here');
  const r = await request(`newreply.php?tid=${tid}&processed=1`, { method: 'POST', form: {
    my_post_key: key, message, action: 'do_newreply', posthash: M.hidden(page.html, 'posthash'),
    subject: M.hidden(page.html, 'subject'), 'postoptions[signature]': '1', submit: 'Post Reply' } });
  const err = M.error(r.html);
  if (err) throw new Error(err);
  return { url: r.url };
}

/* ---------- the sign-in code in the signature: put in, checked by the cockpit server, taken out again ----------
   The original signature is kept on disk until it is back, so a crash in between does not lose it. */
let pendingFile = '';
const setPendingDir = dir => { pendingFile = path.join(dir, 'signature-pending.json'); };
const readPending = () => { try { return JSON.parse(fs.readFileSync(pendingFile, 'utf8')); } catch (e) { return null; } };

async function saveSignature(signature) {
  const page = await request('usercp.php?action=editsig');
  const key = M.hidden(page.html, 'my_post_key');
  if (!key || M.textarea(page.html, 'signature') === null) throw new Error(M.error(page.html) || 'The signature editor did not open');
  const r = await request('usercp.php', { method: 'POST', form: { my_post_key: key, action: 'do_editsig', signature, updateposts: '0' } });
  const err = M.error(r.html);
  if (err) throw new Error(err);
}

async function putCode(code) {
  if (!/^JAC-[A-Z0-9]{5}$/.test(String(code))) throw new Error('Not a cockpit code');
  const s = await needLogin();
  const pending = readPending();
  let orig;
  if (pending && pending.uid === s.uid) orig = pending.signature;
  else {
    const page = await request('usercp.php?action=editsig');
    orig = M.textarea(page.html, 'signature');
    if (orig === null) throw new Error(M.error(page.html) || 'The signature editor did not open');
    fs.writeFileSync(pendingFile, JSON.stringify({ uid: s.uid, signature: orig }));
  }
  await saveSignature((orig ? orig + '\n' : '') + code);
  return { uid: s.uid };
}

async function restoreSignature() {
  const pending = readPending();
  if (!pending) return { restored: false };
  const s = await status();
  if (!s.loggedIn || s.uid !== pending.uid) return { restored: false };
  await saveSignature(pending.signature);
  fs.rmSync(pendingFile, { force: true });
  return { restored: true };
}

async function logout() {
  await ses().clearStorageData({ storages: ['cookies', 'localstorage', 'indexdb', 'cachestorage'] });
}

module.exports = { FORUM, HOST, PARTITION, ses, forumUrl, status, get, threads, newThread, reply, putCode, restoreSignature, logout, setPendingDir, readPending };
