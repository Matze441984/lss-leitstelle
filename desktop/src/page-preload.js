'use strict';
// Brücke zwischen Spielseite (Userscript) und App: Benachrichtigungen, Lautstärke, Zähler
const { contextBridge, ipcRenderer } = require('electron');

let cfg = { volume: { master: 80 }, muted: false, muteGame: true, quiet: { enabled: false } };
try { cfg = ipcRenderer.sendSync('page:get-settings') || cfg; } catch (_) { /* Standard */ }
ipcRenderer.on('settings', (e, s) => { cfg = s || cfg; });

function quietActive() {
  const q = cfg.quiet;
  if (!q || !q.enabled) return false;
  const toMin = s => { const [h, m] = String(s).split(':').map(Number); return (h || 0) * 60 + (m || 0); };
  const d = new Date(); const now = d.getHours() * 60 + d.getMinutes();
  const from = toMin(q.from), to = toMin(q.to);
  return from <= to ? (now >= from && now < to) : (now >= from || now < to);
}

// Zahl als rotes Abzeichen für das Taskleisten-Symbol
function badge(n) {
  try {
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const g = c.getContext('2d');
    g.fillStyle = '#e53935';
    g.beginPath(); g.arc(16, 16, 15, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fff';
    g.font = `bold ${n > 99 ? 13 : 18}px Segoe UI, Arial, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(n > 99 ? '99+' : String(n), 16, 17);
    return c.toDataURL('image/png');
  } catch (_) { return null; }
}

const clean = v => (v === undefined || v === null ? null : String(v).slice(0, 300));

contextBridge.exposeInMainWorld('lssApp', {
  isApp: true,
  readApi: (name, maxAge) => ipcRenderer.invoke('page:read-api', name, maxAge),
  // Lautstärke-Faktor 0..1 je Tonart (Gesamt × einzeln), 0 bei "Ton aus" oder Nachtruhe
  volume(kind) {
    if (cfg.muted) return 0;
    if (quietActive() && cfg.quiet.muteSound) return 0;
    const v = cfg.volume || {};
    const one = v[kind] === undefined ? 100 : Number(v[kind]);
    return Math.max(0, Math.min(1, ((Number(v.master) || 0) / 100) * (one / 100)));
  },
  muteGame() { return cfg.muteGame !== false; },
  notify(kind, d) {
    d = d || {};
    ipcRenderer.send('page:notify', { kind: clean(kind), title: clean(d.title), body: clean(d.body), missionId: clean(d.missionId) });
  },
  stat(name) { ipcRenderer.send('page:stat', clean(name)); },
  menu(x, y) { ipcRenderer.send('page:menu', Number(x) || 0, Number(y) || 0); },
  counts(c) {
    const nf = Number(c && c.notfall) || 0, sp = Number(c && c.sprech) || 0;
    ipcRenderer.send('page:counts', { notfall: nf, sprech: sp }, nf + sp ? badge(nf + sp) : null);
  },
});
