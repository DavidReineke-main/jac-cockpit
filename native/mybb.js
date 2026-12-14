/* Reading MyBB pages: pure functions over the HTML, so they can be tested without the forum. */
'use strict';

const decode = s => String(s || '')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/&apos;/g, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
const text = s => decode(String(s || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

/* The value of a hidden input, e.g. my_post_key or posthash */
function hidden(html, name) {
  const re = new RegExp(`<input[^>]*name=["']${name}["'][^>]*>`, 'i'), tag = (html.match(re) || [])[0];
  const v = tag && tag.match(/value=["']([^"']*)["']/i);
  if (v) return decode(v[1]);
  if (name === 'my_post_key') { const m = html.match(/my_post_key\s*=\s*["']([0-9a-f]+)["']/i); if (m) return m[1]; }
  return '';
}

/* The text of a textarea by name (the signature editor) */
function textarea(html, name) {
  const m = html.match(new RegExp(`<textarea[^>]*name=["']${name}["'][^>]*>([\\s\\S]*?)</textarea>`, 'i'));
  return m ? decode(m[1]) : null;
}

/* MyBB shows errors in a box ("The following errors occurred …") or on an error page */
function error(html) {
  const m = html.match(/<div class="error">([\s\S]*?)<\/div>/i) || html.match(/<td class="trow1">([\s\S]*?)<\/td>/i);
  if (/class="error"|errors occurred|You do not have permission|not logged in|nicht angemeldet/i.test(html) && m) return text(m[1]).slice(0, 400);
  if (/<title>[^<]*(Error|Fehler)[^<]*<\/title>/i.test(html)) return text((html.match(/<div class="trow1"[^>]*>([\s\S]*?)<\/div>/i) || html.match(/<td class="trow1"[^>]*>([\s\S]*?)<\/td>/i) || [])[1] || 'The forum refused it').slice(0, 400);
  return '';
}

/* Threads of a forum page (forumdisplay): id, title, link, author and last post as the page shows them */
function threads(html, base) {
  const re = /id=["']tid_(\d+)["'][^>]*>\s*<a\s+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, hits = [], seen = new Set();
  let m;
  while ((m = re.exec(html))) if (!seen.has(m[1])) { seen.add(m[1]); hits.push(m); }
  return hits.map((h, i) => {
    const row = html.slice(h.index, i + 1 < hits.length ? hits[i + 1].index : h.index + 4000);
    const author = text((row.match(/class=["']author[^"']*["'][^>]*>([\s\S]*?)<\/(?:div|span)>/i) || [])[1] || '');
    const last = text((row.match(/class=["']lastpost[^"']*["'][^>]*>([\s\S]*?)<\/span>/i) || [])[1] || '');
    return { tid: h[1], title: text(h[3]), url: new URL(decode(h[2]), base).href, author, last };
  });
}

/* The display name in a profile page title ("… - Profile of Name") */
function profileName(html) {
  const m = html.match(/<title>[^<]*?Profile of ([^<]+)<\/title>/i);
  return m ? decode(m[1]).trim() : '';
}

/* The mybbuser cookie is "<uid>_<loginkey>" */
function uidFromCookie(v) {
  const m = decodeURIComponent(String(v || '')).match(/^(\d+)_/);
  return m ? m[1] : '';
}

module.exports = { decode, text, hidden, textarea, error, threads, profileName, uidFromCookie };
