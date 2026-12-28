'use strict';
// LSS Leitstelle – PC-App für Leitstellenspiel.de
const path = require('path');
const fs = require('fs');
const {
  app, BrowserWindow, Menu, Tray, Notification, ipcMain, nativeImage, screen,
  session, shell, net, globalShortcut,
} = require('electron');
const store = require('./store');

const { settings } = store;
const GAME = 'https://www.leitstellenspiel.de/';
const SCRIPT_URL = 'https://raw.githubusercontent.com/Matze441984/lss-leitstelle/main/lss-leitstelle.user.js';
const IMG = path.join(__dirname, 'img');
const UI = path.join(__dirname, 'ui');

const LAYOUTS = {
  zwei: { label: 'Dispo + Karte (zwei Fenster)', windows: ['dispo', 'karte'] },
  einzel: { label: 'Ein Bildschirm', windows: ['einzel'] },
};
const WIN_TITLES = { dispo: 'Dispo', karte: 'Karte', einzel: 'Leitstelle', gebaeude: 'Gebäude' };
const PRIMARY = ['dispo', 'einzel'];
const NOTIFY_LABELS = {
  notfall: 'Neue Einsätze', verband: 'Verbandseinsätze', ktp: 'Krankentransporte', sprechwunsch: 'Sprechwünsche',
  wecker: 'Geplante Einsätze', lehrgang: 'Lehrgang fertig', erweiterung: 'Erweiterung fertig',
};

let quitting = false;
let tray = null;
let script = null;
let layout = null;
const wins = {};                 // key -> BrowserWindow
const uiWins = {};               // settings / chooser / notes / summary
let counts = { notfall: 0, sprech: 0 };
let updateReady = false;
let startHidden = process.argv.includes('--hidden');   // Autostart minimiert: Fenster laden, aber nicht zeigen

// ---------------------------------------------------------------------------
// Grundlagen
// ---------------------------------------------------------------------------
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
app.on('second-instance', () => showAll());
app.setAppUserModelId('de.eihsing360.lssleitstelle');

const account = () => settings.accounts.find(a => a.id === settings.account) || settings.accounts[0];
const partition = () => 'persist:lss-' + account().id;
const gameSession = () => session.fromPartition(partition());
const apiBySession = new WeakMap();
const apiNames = new Set(['vehicles', 'buildings', 'credits']);
function readGameApi(ses, name, maxAge) {
  if (!apiNames.has(name)) throw new Error('Unbekannter API-Endpunkt');
  let entries = apiBySession.get(ses);
  if (!entries) {
    entries = new Map();
    apiBySession.set(ses, entries);
    // Ein Login oder Logout kann das Spielkonto innerhalb der Partition ändern.
    ses.cookies.on('changed', (_event, cookie) => {
      if (cookie.domain && /(^|\.)leitstellenspiel\.de$/i.test(cookie.domain) &&
          /session|remember/i.test(cookie.name)) entries.clear();
    });
  }
  const old = entries.get(name);
  if (old?.pending) return old.pending.then(value => ({ ...value, network: false }));
  if (old?.value && Date.now() - old.value.at < maxAge) return Promise.resolve(old.value);
  const startedAt = Date.now();
  const entry = {};
  entry.pending = (async () => {
    try {
      const res = await ses.fetch(GAME + 'api/' + name, {
        cache: 'no-store', credentials: 'include', signal: AbortSignal.timeout(20000),
      });
      if (!res.ok) throw new Error('API antwortet mit ' + res.status);
      const data = await res.json();
      if (name === 'credits' ? !data || (data.credits_user_current == null && data.credits_user_total == null) : !Array.isArray(data)) {
        throw new Error('Unerwartete API-Antwort');
      }
      entry.value = { data, at: Date.now(), startedAt };
      return entry.value;
    } finally { entry.pending = null; }
  })();
  entries.set(name, entry);
  return entry.pending.then(value => ({ ...value, network: true }));
}
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const icon = name => nativeImage.createFromPath(path.join(IMG, name));

function quietActive() {
  const q = settings.quiet;
  if (!q || !q.enabled) return false;
  const toMin = s => { const [h, m] = String(s).split(':').map(Number); return (h || 0) * 60 + (m || 0); };
  const d = new Date(); const now = d.getHours() * 60 + d.getMinutes();
  const from = toMin(q.from), to = toMin(q.to);
  return from <= to ? (now >= from && now < to) : (now >= from || now < to);
}

// ---------------------------------------------------------------------------
// Userscript: bei jedem Start frisch von GitHub, sonst Cache, sonst eingebaute Kopie
// ---------------------------------------------------------------------------
function gameUrl(u) {
  return u.protocol === 'https:' && (u.hostname === 'leitstellenspiel.de' || u.hostname.endsWith('.leitstellenspiel.de'));
}

function validScript(text) {
  if (!text.trimStart().startsWith('// ==UserScript==') || !text.includes('// ==/UserScript==') ||
      !text.includes('@version') || !text.trimEnd().endsWith('})();')) return false;
  try { new (require('node:vm').Script)(text); return true; } catch (_) { return false; }
}

async function loadScript() {
  let t;
  const cache = store.file('lss-leitstelle.user.js');
  try {
    const ctrl = new AbortController();
    t = setTimeout(() => ctrl.abort(), 5000);
    const res = await net.fetch(SCRIPT_URL + '?t=' + Date.now(), { signal: ctrl.signal, cache: 'no-store' });
    if (res.ok) {
      const txt = await res.text();
      if (validScript(txt)) {
        script = txt;
        fs.writeFileSync(cache + '.tmp', txt);
        fs.renameSync(cache + '.tmp', cache);
        return;
      }
    }
  } catch (err) { console.warn('Skript-Update fehlgeschlagen', err.message); }
  finally { clearTimeout(t); }
  if (script) return;
  for (const file of [cache, path.join(__dirname, '..', 'assets', 'lss-leitstelle.user.js')]) {
    try {
      const txt = fs.readFileSync(file, 'utf8');
      if (validScript(txt)) { script = txt; return; }
    } catch (_) { /* nächste Quelle */ }
  }
}

function scriptVersion() {
  const m = script && script.match(/@version\s+(\S+)/);
  return m ? m[1] : '–';
}

function inject(win) {
  const wc = win.webContents;
  let u;
  try { u = new URL(wc.getURL()); } catch (_) { return; }
  if (!gameUrl(u) || (u.pathname !== '/' && u.pathname !== '')) return;
  // Nach dem Login leitet das Spiel auf "/" ohne #dispo/#karte um – Fensteransicht wieder setzen, bevor das Skript startet
  const hash = win.__hash ? `if(!location.hash||location.hash==='#'){history.replaceState(null,'',location.pathname+location.search+'#${win.__hash}');}` : '';
  if (script) wc.executeJavaScript(`(function(){if(window.__lstApp)return;window.__lstApp=1;${hash}\n${script}\n})();`).catch(() => {});
  setTimeout(() => wc.executeJavaScript(`window.__lstAppApi && window.__lstAppApi.setTheme(${JSON.stringify(settings.theme)})`).catch(() => {}), 1500);
}

// ---------------------------------------------------------------------------
// Spielfenster
// ---------------------------------------------------------------------------
function visibleBounds(saved, fallback) {
  if (!saved || !saved.bounds) return fallback;
  const b = saved.bounds;
  const ok = screen.getAllDisplays().some(d => {
    const a = d.workArea;
    return b.x < a.x + a.width - 50 && b.x + b.width > a.x + 50 && b.y < a.y + a.height - 50 && b.y + b.height > a.y;
  });
  return ok ? b : fallback;
}

function defaultBounds(key) {
  const displays = screen.getAllDisplays();
  const prim = screen.getPrimaryDisplay();
  let d = prim;
  if ((key === 'karte' || key === 'gebaeude') && displays.length > 1) d = displays.find(x => x.id !== prim.id) || prim;
  const a = d.workArea;
  if (key === 'karte' && d === prim) return { x: a.x + Math.round(a.width / 2), y: a.y, width: Math.round(a.width / 2), height: a.height };
  if (key === 'dispo' && displays.length === 1) return { x: a.x, y: a.y, width: Math.round(a.width / 2), height: a.height };
  return { x: a.x, y: a.y, width: a.width, height: a.height };
}

function saveWinState(key, win) {
  if (!settings.rememberWindows || win.isDestroyed()) return;
  const st = settings.windows[key] || {};
  st.maximized = win.isMaximized();
  st.fullscreen = win.isFullScreen();
  if (!st.maximized && !st.fullscreen && !win.isMinimized()) st.bounds = win.getBounds();
  st.zoom = win.webContents.getZoomFactor();
  settings.windows[key] = st;
  store.saveSettings();
}

function createGameWindow(key, hash = key) {
  const saved = settings.windows[key] || {};
  const bounds = settings.rememberWindows ? visibleBounds(saved, defaultBounds(key)) : defaultBounds(key);
  const win = new BrowserWindow({
    ...bounds,
    minWidth: 480, minHeight: 360,
    show: false,
    title: `LSS Leitstelle – ${WIN_TITLES[hash]}`,
    icon: path.join(IMG, 'icon.png'),
    backgroundColor: '#0b1117',
    autoHideMenuBar: true,
    alwaysOnTop: !!saved.alwaysOnTop,
    webPreferences: {
      partition: partition(),
      preload: path.join(__dirname, 'page-preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      spellcheck: false,
    },
  });
  win.__key = key;      // Fensterplatz (Position wird darunter gemerkt)
  win.__hash = hash;    // angezeigte Ansicht (#dispo, #karte, #gebaeude …)
  wins[key] = win;
  const hideOnStart = startHidden;
  const wc = win.webContents;

  win.once('ready-to-show', () => {
    if (saved.maximized) win.maximize();
    if (saved.fullscreen) win.setFullScreen(true);
    if (!hideOnStart) win.show();
  });
  // Titel nicht von der Seite überschreiben lassen
  win.on('page-title-updated', e => e.preventDefault());

  wc.on('did-finish-load', () => {
    wc.setZoomFactor(saved.zoom || settings.zoom || 1);
    inject(win);
  });
  // Offline / Ladefehler: eigene Seite mit automatischem Neuversuch statt weißer Fläche
  wc.on('did-fail-load', (e, code, desc, url, isMain) => {
    if (!isMain || code === -3) return; // -3 = abgebrochen (normale Navigation)
    win.loadFile(path.join(UI, 'offline.html'), { query: { u: url && url.startsWith('http') ? url : GAME + '#' + win.__hash, e: desc } });
  });
  // Absturzschutz
  let hangTimer = null;
  win.on('unresponsive', () => {
    clearTimeout(hangTimer);
    hangTimer = setTimeout(() => { try { wc.forcefullyCrashRenderer(); wc.reload(); } catch (_) { /* egal */ } }, 30000);
  });
  win.on('responsive', () => clearTimeout(hangTimer));
  wc.on('render-process-gone', (e, details) => {
    if (quitting || details.reason === 'clean-exit') return;
    setTimeout(() => { if (!win.isDestroyed()) wc.reload(); }, 3000);
  });

  // Fremde Links im Standardbrowser, Spiel-Popups in eigenem Fenster mit gleicher Anmeldung
  wc.setWindowOpenHandler(({ url }) => {
    try {
      if (gameUrl(new URL(url))) {
        return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, icon: path.join(IMG, 'icon.png'), backgroundColor: '#0b1117' } };
      }
    } catch (_) { /* egal */ }
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  wc.on('will-navigate', (e, url) => {
    try {
      if (gameUrl(new URL(url))) return;
    } catch (_) { /* ungültige Navigation abbrechen */ }
    e.preventDefault();
    if (/^https?:/i.test(url)) shell.openExternal(url);
  });

  // Tasten nur im App-Fenster (nicht systemweit)
  wc.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    const k = input.key;
    if (k === 'Escape') { wc.executeJavaScript('window.__lstAppApi && window.__lstAppApi.closeLightbox()').catch(() => {}); return; }
    if (k === 'F1') { e.preventDefault(); focusWin(wins.dispo || wins.einzel); }
    else if (k === 'F2') { e.preventDefault(); focusWin(wins.karte || wins.einzel); }
    else if (k === 'F3') { e.preventDefault(); nextMission(); }
    else if (k === 'F4') { e.preventDefault(); toggleBuildings(!settings.buildingsView); }
    else if (k === 'F5') { e.preventDefault(); input.control ? reloadScriptAndWindows() : wc.reload(); }
    else if (k === 'F11') { e.preventDefault(); win.setFullScreen(!win.isFullScreen()); }
    else if (input.control && k.toLowerCase() === 'm') { e.preventDefault(); toggleMute(); }
    else if (input.control && k === ',') { e.preventDefault(); openUi('settings'); }
    else if (input.control && (k === '+' || k === '=')) { e.preventDefault(); zoom(win, 0.1); }
    else if (input.control && k === '-') { e.preventDefault(); zoom(win, -0.1); }
    else if (input.control && k === '0') { e.preventDefault(); zoom(win, 0); }
  });

  let saveTimer = null;
  const queueSave = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => saveWinState(key, win), 500); };
  ['resize', 'move', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen'].forEach(ev => win.on(ev, queueSave));
  win.on('close', e => {
    saveWinState(key, win);
    // Eigenes Gebäude-Fenster (Ein-Bildschirm-Ansicht): X schließt es wirklich
    if (key === 'gebaeude' && !quitting) { settings.buildingsView = false; store.saveSettings(); buildTray(); return; }
    if (!quitting && settings.closeToTray) { e.preventDefault(); win.hide(); }
  });
  win.on('closed', () => { if (wins[key] !== win) return; delete wins[key]; if (!quitting && !Object.keys(wins).length && !settings.closeToTray) app.quit(); });
  win.on('focus', () => { if (settings.notify.flash) win.flashFrame(false); });

  win.loadURL(GAME + '#' + hash);
  return win;
}

function zoom(win, delta) {
  const wc = win.webContents;
  const z = delta === 0 ? 1 : Math.min(2, Math.max(0.5, Math.round((wc.getZoomFactor() + delta) * 10) / 10));
  wc.setZoomFactor(z);
  saveWinState(win.__key, win);
}

function focusWin(win) {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function primaryWin() { return wins.dispo || wins.einzel || wins.gebaeude || Object.values(wins)[0]; }

function nextMission() {
  const w = wins.dispo || wins.einzel;
  if (!w) return;
  focusWin(w);
  w.webContents.executeJavaScript('window.__lstAppApi && window.__lstAppApi.nextMission()').catch(() => {});
}

// Fenster je Ansicht: bei "Dispo + Karte" wird das Kartenfenster zur Gebäudeansicht,
// bei "Ein Bildschirm" öffnet die Gebäudeansicht ein eigenes Fenster
function layoutWindows(mode) {
  const list = LAYOUTS[mode].windows.map(k => [k, k]);
  if (settings.buildingsView) {
    if (mode === 'zwei') list[1] = ['karte', 'gebaeude'];
    else list.push(['gebaeude', 'gebaeude']);
  }
  return list;
}

function openLayout(mode) {
  if (mode === 'gebaeude') { mode = 'zwei'; settings.buildingsView = true; }   // alte Einstellung
  if (!LAYOUTS[mode]) mode = 'zwei';
  layout = mode;
  settings.lastMode = mode;
  store.saveSettings();
  const want = layoutWindows(mode);
  Object.keys(wins).forEach(k => { if (!want.some(([key]) => key === k)) { const w = wins[k]; delete wins[k]; w.destroy(); } });
  want.forEach(([k, hash]) => {
    if (!wins[k]) createGameWindow(k, hash);
    else { setWinHash(wins[k], hash); if (!startHidden) focusWin(wins[k]); }
  });
  buildTray();
}

function setWinHash(win, hash) {
  if (!win || win.isDestroyed() || win.__hash === hash) return;
  win.__hash = hash;
  win.setTitle(`LSS Leitstelle – ${WIN_TITLES[hash]}`);
  win.webContents.executeJavaScript(`location.hash=${JSON.stringify('#' + hash)}`).catch(() => {});
}

function toggleBuildings(on) {
  settings.buildingsView = !!on;
  store.saveSettings();
  if (layout === 'zwei') {
    setWinHash(wins.karte, on ? 'gebaeude' : 'karte');
    focusWin(wins.karte);
  } else if (on) {
    if (!wins.gebaeude) createGameWindow('gebaeude', 'gebaeude'); else focusWin(wins.gebaeude);
  } else if (wins.gebaeude) {
    const w = wins.gebaeude; delete wins.gebaeude; saveWinState('gebaeude', w); w.destroy();
  }
  buildTray();
}

function showAll() {
  startHidden = false;
  if (!Object.keys(wins).length) { startup(true); return; }
  Object.values(wins).forEach(w => { if (w.isMinimized()) w.restore(); w.show(); });
  focusWin(primaryWin());
}
function hideAll() { Object.values(wins).forEach(w => w.hide()); }

async function reloadScriptAndWindows() {
  await loadScript();
  Object.values(wins).forEach(w => w.webContents.reload());
  buildTray();
}

function switchAccount(id) {
  if (!settings.accounts.some(a => a.id === id) || id === settings.account) return;
  Object.values(wins).forEach(w => saveWinState(w.__key, w));
  for (const key of ['notes', 'summary']) {
    if (uiWins[key] && !uiWins[key].isDestroyed()) uiWins[key].close();
  }
  settings.account = id;
  store.saveSettings();
  Object.keys(wins).forEach(k => { const w = wins[k]; delete wins[k]; w.destroy(); });
  openLayout(layout || settings.lastMode);
  broadcastSettings();
}

// ---------------------------------------------------------------------------
// Benachrichtigungen, Zähler, Statistik
// ---------------------------------------------------------------------------
function toggleMute() {
  settings.muted = !settings.muted;
  store.saveSettings();
  broadcastSettings();
  buildTray();
}

function broadcastSettings() {
  const payload = pageSettings();
  Object.values(wins).forEach(w => { if (!w.isDestroyed()) w.webContents.send('settings', payload); });
  Object.values(uiWins).forEach(w => { if (w && !w.isDestroyed()) w.webContents.send('settings', settings); });
}

function pageSettings() {
  return { volume: settings.volume, muted: settings.muted, muteGame: settings.muteGame, quiet: settings.quiet };
}

ipcMain.handle('page:read-api', (event, name, maxAge) => {
  if (!event.senderFrame || event.senderFrame !== event.sender.mainFrame ||
      !gameUrl(new URL(event.senderFrame.url))) throw new Error('Ungültiger API-Aufrufer');
  return readGameApi(event.sender.session, name, Math.max(0, Math.min(Number(maxAge) || 0, 120000)));
});
ipcMain.on('page:get-settings', e => { e.returnValue = pageSettings(); });

ipcMain.on('page:notify', (e, d) => {
  const n = settings.notify;
  if (!d || !n.enabled || !n[d.kind]) return;
  if (quietActive() && settings.quiet.muteNotify) return;
  if (!Notification.isSupported()) return;
  const note = new Notification({
    title: d.title || NOTIFY_LABELS[d.kind] || 'LSS Leitstelle',
    body: d.body || '',
    icon: path.join(IMG, 'icon.png'),
    silent: true,                // Ton macht das Skript selbst (mit Lautstärke aus den Einstellungen)
  });
  note.on('click', () => {
    const w = wins.dispo || wins.einzel || primaryWin();
    focusWin(w);
    if (w && d.missionId) w.webContents.executeJavaScript(`window.__lstAppApi && window.__lstAppApi.openMission(${JSON.stringify(String(d.missionId))})`).catch(() => {});
  });
  note.show();
  if (n.flash && ['notfall', 'sprechwunsch', 'wecker'].includes(d.kind)) {
    const w = wins.dispo || wins.einzel;
    if (w && !w.isFocused()) w.flashFrame(true);
  }
});

ipcMain.on('page:stat', (e, name) => {
  if (!['new', 'done', 'sprech'].includes(name)) return;
  const day = dayStats();
  day[name] = (day[name] || 0) + 1;
  store.saveStats();
});

ipcMain.on('page:counts', (e, c, badgeUrl) => {
  counts = { notfall: Number(c && c.notfall) || 0, sprech: Number(c && c.sprech) || 0 };
  const w = BrowserWindow.fromWebContents(e.sender);
  if (w && process.platform === 'win32') {
    const total = counts.notfall + counts.sprech;
    try { w.setOverlayIcon(total && badgeUrl ? nativeImage.createFromDataURL(badgeUrl) : null, total ? `${counts.notfall} Notfälle, ${counts.sprech} Sprechwünsche` : ''); } catch (_) { /* egal */ }
  }
  updateTrayTip();
});

function dayStats(acc = account().id, date = today()) {
  store.stats[acc] = store.stats[acc] || {};
  store.stats[acc][date] = store.stats[acc][date] || { new: 0, done: 0, sprech: 0 };
  return store.stats[acc][date];
}

// Credits alle 5 Minuten merken – daraus wird "heute verdient"
async function pollCredits() {
  const accountId = account().id;
  try {
    const { data: j } = await readGameApi(gameSession(), 'credits', 30000);
    const total = Number(j.credits_user_total ?? j.credits_user_current);
    if (!Number.isFinite(total)) return;
    const day = dayStats(accountId);
    if (day.creditsStart === undefined) day.creditsStart = total;
    day.creditsLast = total;
    day.creditsCurrent = Number(j.credits_user_current);
    store.saveStats();
  } catch (_) { /* nicht angemeldet oder offline */ }
}

// ---------------------------------------------------------------------------
// Tray
// ---------------------------------------------------------------------------
function updateTrayTip() {
  if (!tray) return;
  tray.setToolTip(`LSS Leitstelle (${account().name})\nNotfälle: ${counts.notfall} · Sprechwünsche: ${counts.sprech}${settings.muted ? '\nTon aus' : ''}`);
}

function buildTray() {
  if (!tray) {
    tray = new Tray(icon('tray.png'));
    tray.on('click', () => showAll());
  }
  tray.setContextMenu(Menu.buildFromTemplate(menuTemplate()));
  updateTrayTip();
}

ipcMain.on('page:menu', (e, x, y) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  if (!w) return;
  const z = e.sender.getZoomFactor() || 1;
  Menu.buildFromTemplate(menuTemplate()).popup({ window: w, x: Math.round(x * z), y: Math.round(y * z) });
});

function menuTemplate() {
  return [
    { label: 'Einstellungen … (Strg+,)', click: () => openUi('settings') },
    { label: 'Anzeigen', click: showAll },
    { label: 'Nächster offener Einsatz (F3)', click: nextMission },
    { type: 'separator' },
    ...Object.entries(LAYOUTS).map(([k, l]) => ({ label: l.label, type: 'radio', checked: layout === k, click: () => openLayout(k) })),
    { label: layout === 'einzel' ? 'Gebäude in eigenem Fenster (F4)' : 'Gebäude statt Karte (F4)', type: 'checkbox', checked: !!settings.buildingsView, click: m => toggleBuildings(m.checked) },
    { type: 'separator' },
    { label: 'Ton aus (Strg+M)', type: 'checkbox', checked: settings.muted, click: toggleMute },
    { label: 'Spieltöne des Spiels stumm', type: 'checkbox', checked: settings.muteGame !== false, click: m => { settings.muteGame = m.checked; store.saveSettings(); broadcastSettings(); } },
    { label: 'Benachrichtigungen', type: 'checkbox', checked: settings.notify.enabled, click: m => { settings.notify.enabled = m.checked; store.saveSettings(); broadcastSettings(); } },
    { label: 'Design', submenu: [['leitstelle', 'Leitstelle (dunkel)'], ['klassisch', 'Klassisch (hell)']].map(([k, l]) => ({ label: l, type: 'radio', checked: settings.theme === k, click: () => { settings.theme = k; store.saveSettings(); applySettings({ themeChanged: true }); } })) },
    { type: 'separator' },
    { label: 'Tageszusammenfassung …', click: () => openUi('summary') },
    { label: 'Notizen zu Wachen …', click: () => openUi('notes') },
    { label: 'Account', submenu: settings.accounts.map(a => ({ label: a.name, type: 'radio', checked: a.id === settings.account, click: () => switchAccount(a.id) })) },
    { type: 'separator' },
    { label: `Skript ${scriptVersion()} – neu laden (Strg+F5)`, click: reloadScriptAndWindows },
    ...(updateReady ? [{ label: 'Update installieren (Neustart)', click: () => { quitting = true; require('electron-updater').autoUpdater.quitAndInstall(); } }] : []),
    { label: `App-Version ${app.getVersion()}`, enabled: false },
    { label: 'Beenden', click: () => { quitting = true; app.quit(); } },
  ];
}

// ---------------------------------------------------------------------------
// Eigene Fenster: Start-Auswahl, Einstellungen, Notizen, Tageszusammenfassung
// ---------------------------------------------------------------------------
const UI_DEF = {
  chooser: { w: 520, h: 420, title: 'LSS Leitstelle – Ansicht wählen' },
  settings: { w: 760, h: 820, title: 'LSS Leitstelle – Einstellungen' },
  notes: { w: 820, h: 640, title: 'LSS Leitstelle – Notizen zu Wachen' },
  summary: { w: 760, h: 620, title: 'LSS Leitstelle – Tageszusammenfassung' },
};

function openUi(name) {
  if (uiWins[name] && !uiWins[name].isDestroyed()) { focusWin(uiWins[name]); return uiWins[name]; }
  const d = UI_DEF[name];
  const w = new BrowserWindow({
    width: d.w, height: d.h, title: d.title, icon: path.join(IMG, 'icon.png'), autoHideMenuBar: true,
    backgroundColor: '#0d141c', show: false,
    webPreferences: { preload: path.join(__dirname, 'ui-preload.js'), contextIsolation: true, sandbox: true },
  });
  w.on('page-title-updated', e => e.preventDefault());
  w.once('ready-to-show', () => w.show());
  w.on('closed', () => { delete uiWins[name]; });
  w.loadFile(path.join(UI, name + '.html'));
  uiWins[name] = w;
  return w;
}

ipcMain.handle('ui:get', () => ({
  settings, layouts: Object.fromEntries(Object.entries(LAYOUTS).map(([k, l]) => [k, l.label])), notifyLabels: NOTIFY_LABELS,
  appVersion: app.getVersion(), scriptVersion: scriptVersion(), account: account(), updateReady,
}));

ipcMain.handle('ui:set', (e, patch) => {
  const oldTheme = settings.theme;
  store.patchSettings(patch || {});
  applySettings({ themeChanged: oldTheme !== settings.theme });
  return settings;
});

ipcMain.handle('ui:choose', (e, mode, remember) => {
  if (remember) { settings.startMode = mode; store.saveSettings(); }
  openLayout(mode);
  if (uiWins.chooser) uiWins.chooser.close();
});

ipcMain.handle('ui:account-add', (e, name) => {
  name = String(name || '').trim().slice(0, 40);
  if (!name) return settings;
  let id = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'acc';
  while (settings.accounts.some(a => a.id === id)) id += '-2';
  settings.accounts.push({ id, name });
  store.saveSettings();
  buildTray();
  return settings;
});
ipcMain.handle('ui:account-remove', async (e, id) => {
  if (id === settings.account || settings.accounts.length < 2) return settings;
  settings.accounts = settings.accounts.filter(a => a.id !== id);
  store.saveSettings();
  try { await session.fromPartition('persist:lss-' + id).clearStorageData(); } catch (_) { /* egal */ }
  buildTray();
  return settings;
});
ipcMain.handle('ui:account-switch', (e, id) => { switchAccount(id); return settings; });
ipcMain.handle('ui:reset-windows', () => {
  settings.windows = {};
  store.saveSettings();
  Object.values(wins).forEach(w => { w.setFullScreen(false); w.unmaximize(); w.setBounds(defaultBounds(w.__key)); });
});

ipcMain.handle('ui:summary', () => {
  const acc = store.stats[account().id] || {};
  const days = Object.keys(acc).sort().reverse().slice(0, 14).map(date => {
    const d = acc[date];
    return { date, new: d.new || 0, done: d.done || 0, sprech: d.sprech || 0,
      earned: d.creditsLast !== undefined && d.creditsStart !== undefined ? d.creditsLast - d.creditsStart : null, current: d.creditsCurrent };
  });
  return { account: account().name, days };
});
ipcMain.handle('ui:summary-refresh', async () => { await pollCredits(); return true; });

ipcMain.handle('ui:buildings', async () => {
  try {
    const { data: list } = await readGameApi(gameSession(), 'buildings', 30000);
    return list.map(b => ({ id: b.id, name: String(b.caption).trim(), type: b.building_type, personal: b.personal_count, soll: b.personal_count_target }))
      .sort((a, c) => a.name.localeCompare(c.name, 'de'));
  } catch (_) { return null; }
});
ipcMain.handle('ui:notes-get', () => store.notes[account().id] || {});
ipcMain.handle('ui:notes-set', (e, accountId, bid, text) => {
  if (accountId !== account().id) return false;
  const acc = store.notes[account().id] = store.notes[account().id] || {};
  if (String(text || '').trim()) acc[bid] = String(text); else delete acc[bid];
  return store.saveNotes();
});
ipcMain.handle('ui:install-update', () => { if (updateReady) { quitting = true; require('electron-updater').autoUpdater.quitAndInstall(); } });

function applySettings(opts = {}) {
  applyAutostart();
  applyHotkey();
  Object.values(wins).forEach(w => {
    const st = settings.windows[w.__key] || {};
    w.setAlwaysOnTop(!!st.alwaysOnTop);
  });
  if (opts.themeChanged) {
    Object.values(wins).forEach(w => w.webContents.executeJavaScript(`window.__lstAppApi && window.__lstAppApi.setTheme(${JSON.stringify(settings.theme)})`).catch(() => {}));
  }
  broadcastSettings();
  buildTray();
}

function applyAutostart() {
  if (!app.isPackaged) return;
  app.setLoginItemSettings({ openAtLogin: !!settings.autostart, args: settings.autostartHidden ? ['--hidden'] : [] });
}

function applyHotkey() {
  globalShortcut.unregisterAll();
  if (settings.globalHotkey) { try { globalShortcut.register('CommandOrControl+Shift+L', showAll); } catch (_) { /* belegt */ } }
}

// ---------------------------------------------------------------------------
// Updates der App (Installationsprogramm unter GitHub Releases)
// ---------------------------------------------------------------------------
function setupUpdater() {
  if (!app.isPackaged) return;
  const { autoUpdater } = require('electron-updater');
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-downloaded', info => {
    updateReady = true;
    buildTray();
    if (Notification.isSupported()) {
      const n = new Notification({ title: 'Update bereit', body: `Version ${info.version} wird beim Beenden installiert. Klick = jetzt neu starten.`, icon: path.join(IMG, 'icon.png') });
      n.on('click', () => { quitting = true; autoUpdater.quitAndInstall(); });
      n.show();
    }
  });
  autoUpdater.on('error', () => { /* still – nächster Versuch später */ });
  const check = () => autoUpdater.checkForUpdates().catch(() => {});
  setTimeout(check, 15000);
  setInterval(check, 6 * 3600 * 1000);
}

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------
function startup(fromTray) {
  if (fromTray) startHidden = false;
  if (settings.startMode === 'ask' && !startHidden) { openUi('chooser'); return; }
  openLayout(settings.startMode === 'ask' ? (settings.lastMode || 'zwei') : settings.startMode);
  startHidden = false;
}

app.whenReady().then(async () => {
  if (!gotLock) return;
  Menu.setApplicationMenu(null);
  await loadScript();
  buildTray();
  applyAutostart();
  applyHotkey();
  startup();
  setupUpdater();
  pollCredits();
  setInterval(pollCredits, 5 * 60 * 1000);

});

app.on('before-quit', () => { quitting = true; Object.values(wins).forEach(w => saveWinState(w.__key, w)); });
app.on('will-quit', () => { store.flushAll(); globalShortcut.unregisterAll(); });
app.on('window-all-closed', () => {
  // Beim Layout- oder Kontowechsel entstehen die Ersatzfenster im selben Durchlauf.
  setImmediate(() => {
    if (!quitting && !settings.closeToTray && !BrowserWindow.getAllWindows().length) app.quit();
  });
});
