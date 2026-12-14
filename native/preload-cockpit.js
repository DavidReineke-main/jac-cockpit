/* What the cockpit page may ask of the app (main.js checks that it is the cockpit server's page) */
'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const call = (n, ...a) => ipcRenderer.invoke(n, ...a).catch(e => { throw new Error(String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); });

contextBridge.exposeInMainWorld('jacNative', {
  app: 'JAC Cockpit desktop', platform: process.platform,
  setup: () => call('app:setup'),
  forum: {
    status: () => call('forum:status'),
    open: url => call('forum:open', url || ''),
    get: p => call('forum:get', p),
    threads: fid => call('forum:threads', String(fid)),
    newThread: (fid, subject, message) => call('forum:newThread', String(fid), String(subject), String(message)),
    reply: (tid, message) => call('forum:reply', String(tid), String(message)),
    putCode: code => call('forum:putCode', String(code)),
    restoreSignature: () => call('forum:restore'),
    onChange: cb => { ipcRenderer.on('forum:changed', () => cb()); },
  },
});
