'use strict';
const $ = s => document.querySelector(s);
document.addEventListener('click', e => { const b = e.target.closest('[data-nav]'); if (b) window.ui.nav(b.dataset.nav); });
$('#go').addEventListener('submit', e => { e.preventDefault(); window.ui.nav('go', $('#url').value.trim()); });
window.ui.onState(s => {
  if (document.activeElement !== $('#url')) $('#url').value = s.url || '';
  $('[data-nav=back]').disabled = !s.back; $('[data-nav=fwd]').disabled = !s.fwd;
  const f = s.forum || {};
  $('#who').innerHTML = '';
  if (f.loggedIn) { const b = document.createElement('b'); b.textContent = f.name || ('user ' + f.uid); $('#who').append('Logged in as ', b); }
  else $('#who').textContent = 'Not logged in';
  $('#login').hidden = !!f.loggedIn; $('#logout').hidden = !f.loggedIn;
});
