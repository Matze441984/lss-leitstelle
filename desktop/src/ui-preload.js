'use strict';
// Brücke für die eigenen Fenster (Einstellungen, Start-Auswahl, Notizen, Zusammenfassung)
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('app', {
  get: () => ipcRenderer.invoke('ui:get'),
  set: patch => ipcRenderer.invoke('ui:set', patch),
  choose: (mode, remember) => ipcRenderer.invoke('ui:choose', mode, remember),
  accountAdd: name => ipcRenderer.invoke('ui:account-add', name),
  accountRemove: id => ipcRenderer.invoke('ui:account-remove', id),
  accountSwitch: id => ipcRenderer.invoke('ui:account-switch', id),
  resetWindows: () => ipcRenderer.invoke('ui:reset-windows'),
  summary: () => ipcRenderer.invoke('ui:summary'),
  summaryRefresh: () => ipcRenderer.invoke('ui:summary-refresh'),
  buildings: () => ipcRenderer.invoke('ui:buildings'),
  notesGet: () => ipcRenderer.invoke('ui:notes-get'),
  notesSet: (accountId, bid, text) => ipcRenderer.invoke('ui:notes-set', accountId, bid, text),
  installUpdate: () => ipcRenderer.invoke('ui:install-update'),
  onSettings: fn => ipcRenderer.on('settings', (e, s) => fn(s)),
});
