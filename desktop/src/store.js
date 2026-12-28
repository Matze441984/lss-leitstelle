'use strict';
// Einstellungen, Statistik und Notizen als JSON im Benutzerordner der App
const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const DEFAULTS = {
  startMode: 'ask',            // ask | zwei | einzel
  lastMode: 'zwei',
  buildingsView: false,      // Gebäudeansicht: statt Karte (zwei Fenster) bzw. eigenes Fenster (ein Bildschirm)
  rememberWindows: true,
  windows: {},                 // je Fenster: bounds, displayId, maximized, fullscreen, alwaysOnTop
  zoom: 1.0,
  theme: 'leitstelle',         // klassisch | leitstelle
  muted: false,
  muteGame: true,              // Originaltöne des Spiels stumm (nur in der App)
  volume: { master: 80, notfall: 100, verband: 80, ktp: 60, sprechwunsch: 100, wecker: 100 },
  notify: {
    enabled: true,
    notfall: true, verband: true, ktp: false, sprechwunsch: true, wecker: true,
    lehrgang: true, erweiterung: true,
    flash: true,               // Taskleiste blinken lassen
  },
  quiet: { enabled: false, from: '23:00', to: '06:00', muteSound: true, muteNotify: true },
  autostart: false,
  autostartHidden: true,
  closeToTray: true,
  globalHotkey: true,          // Strg+Umschalt+L holt die App nach vorn
  accounts: [{ id: 'standard', name: 'Standard' }],
  account: 'standard',
};

function file(name) { return path.join(app.getPath('userData'), name); }

function readJson(name, fallback) {
  try { return JSON.parse(fs.readFileSync(file(name), 'utf8')); } catch (_) { return fallback; }
}

const pending = new Map();
function flush(name) {
  const item = pending.get(name);
  if (!item) return true;
  clearTimeout(item.timer);
  try {
    const tmp = file(name) + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(item.data, null, 2));
    fs.renameSync(tmp, file(name));
    pending.delete(name);
    item.resolve(true);
    return true;
  } catch (e) {
    console.error('Speichern fehlgeschlagen', name, e);
    item.failed = true;
    item.resolve(false);
    return false;
  }
}

function writeJson(name, data) {
  let item = pending.get(name);
  if (!item || item.failed) {
    item = {};
    item.result = new Promise(resolve => { item.resolve = resolve; });
    pending.set(name, item);
  }
  clearTimeout(item.timer);
  item.data = data;
  item.timer = setTimeout(() => flush(name), 300);
  return item.result;
}

function deepMerge(base, extra) {
  const out = Array.isArray(base) ? base.slice() : Object.assign({}, base);
  Object.entries(extra || {}).forEach(([k, v]) => {
    if (v && typeof v === 'object' && !Array.isArray(v) && base && typeof base[k] === 'object' && !Array.isArray(base[k])) out[k] = deepMerge(base[k], v);
    else out[k] = v;
  });
  return out;
}

const settings = deepMerge(DEFAULTS, readJson('settings.json', {}));
const stats = readJson('stats.json', {});     // { account: { 'YYYY-MM-DD': { new, done, sprech, creditsStart, creditsLast } } }
const notes = readJson('notes.json', {});     // { account: { buildingId: text } }

module.exports = {
  DEFAULTS,
  settings,
  stats,
  notes,
  saveSettings() { writeJson('settings.json', settings); },
  saveStats() { writeJson('stats.json', stats); },
  flushAll() { for (const name of pending.keys()) flush(name); },
  saveNotes() { return writeJson('notes.json', notes); },
  patchSettings(patch) {
    const merged = deepMerge(settings, patch);
    Object.keys(merged).forEach(k => { settings[k] = merged[k]; });
    writeJson('settings.json', settings);
    return settings;
  },
  file,
};
