/* The app's own small pages: forum toolbar and setup */
'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('ui', {
  nav: (cmd, arg) => ipcRenderer.invoke('bar:nav', cmd, arg),
  onState: cb => ipcRenderer.on('bar:state', (_e, s) => cb(s)),
  setupGet: () => ipcRenderer.invoke('setup:get'),
  setupSave: v => ipcRenderer.invoke('setup:save', v),
});
