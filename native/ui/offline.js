'use strict';
const q = new URLSearchParams(location.search), server = q.get('server') || '';
document.getElementById('what').textContent = `${server || 'No address set'}${q.get('error') ? ' (' + q.get('error') + ')' : ''}. Check your connection, or whether the address is right.`;
document.getElementById('retry').onclick = () => { if (/^https?:\/\//.test(server)) location.href = server + '/'; };
document.getElementById('setup').onclick = () => window.jacNative && window.jacNative.setup();
document.getElementById('forum').onclick = () => window.jacNative && window.jacNative.forum.open();
