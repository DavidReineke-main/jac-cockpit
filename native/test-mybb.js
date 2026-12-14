/* node test-mybb.js: the MyBB readers against small samples of MyBB 1.8 markup */
'use strict';
const assert = require('assert');
const M = require('./mybb');

const editsig = `<script>var my_post_key = "abc123";</script><form action="usercp.php" method="post">
<input type="hidden" name="my_post_key" value="abc123" /><textarea name="signature" id="signature" rows="15" cols="70">[b]Flt Lt X[/b] &amp; co &lt;3</textarea></form>`;
assert.strictEqual(M.hidden(editsig, 'my_post_key'), 'abc123');
assert.strictEqual(M.textarea(editsig, 'signature'), '[b]Flt Lt X[/b] & co <3');
assert.strictEqual(M.hidden('<script>var my_post_key = "ff00";</script>', 'my_post_key'), 'ff00');
assert.strictEqual(M.hidden('<input type="hidden" name="posthash" value="9f8e" />', 'posthash'), '9f8e');

const fd = `<tr class="inline_row"><td><span class=" subject_new" id="tid_1201"><a href="thread-1201.html">Patrol Report – No. 18 C Flight – 5 Dec</a></span>
<div class="author smalltext"><a href="user-2.html">C. Lead</a></div></td><td><span class="lastpost smalltext">Yesterday, 22:10<br /><a href="x">Last Post</a>: C. Lead</span></td></tr>
<tr class="inline_row"><td><span class=" subject_old" id="tid_1188"><a href="showthread.php?tid=1188">LOA &amp; Absence</a></span></td></tr>`;
const t = M.threads(fd, 'https://4thib.co.uk/forum-30.html');
assert.strictEqual(t.length, 2);
assert.deepStrictEqual([t[0].tid, t[0].title, t[0].url], ['1201', 'Patrol Report – No. 18 C Flight – 5 Dec', 'https://4thib.co.uk/thread-1201.html']);
assert.strictEqual(t[0].author, 'C. Lead');
assert.ok(t[0].last.startsWith('Yesterday, 22:10'));
assert.strictEqual(t[1].title, 'LOA & Absence');
assert.strictEqual(t[1].url, 'https://4thib.co.uk/showthread.php?tid=1188');

assert.strictEqual(M.profileName('<title>4th Infantry Brigade - Profile of C. Lead</title>'), 'C. Lead');
assert.strictEqual(M.uidFromCookie('4792_AbCdEf'), '4792');
assert.strictEqual(M.uidFromCookie('4792%5FAbCdEf'), '4792');
assert.strictEqual(M.uidFromCookie('0_x'), '0');
assert.strictEqual(M.uidFromCookie(''), '');

assert.ok(M.error('<title>Forum - Error</title><td class="trow1">You do not have permission to access this page.</td>').includes('permission'));
assert.strictEqual(M.error('<title>Thread</title><div>fine</div>'), '');
assert.ok(M.error('<div class="error"><p><em>Please correct the following errors before continuing:</em></p><ul><li>The subject is too short.</li></ul></div>').includes('subject is too short'));
console.log('mybb: ok');
