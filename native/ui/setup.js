'use strict';
const $ = s => document.querySelector(s);
window.ui.setupGet().then(c => { $('#server').value = c.server || ''; $('#server').focus(); });
$('#f').addEventListener('submit', async e => {
  e.preventDefault();
  try { await window.ui.setupSave($('#server').value); }
  catch (err) { $('#err').hidden = false; $('#err').textContent = String(err.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''); }
});
